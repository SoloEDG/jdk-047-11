import { simulateDuel, toggleCell } from './duelEngine';
import { listLegalActions } from './duelEngine';
import type {
  CandidateClass,
  DuelConfig,
  DuelSnapshot,
  LegalAction,
  PlayerId,
  RootState,
} from '../model/duelTypes';

export interface NodeMove {
  ordinal: number;
  action: LegalAction;
  player: PlayerId;
  before: 0 | 1;
  after: 0 | 1;
}

export interface NodeVerdict {
  key: string;
  path: number[];
  depth: number;
  /** 该局面下一名行动方。 */
  turn: PlayerId;
  terminal: boolean;
  /** 所有合法延续均已搜索且完整。 */
  complete: boolean;
  /** 节点预算截断导致至少一条合法分支未搜索。 */
  truncated: boolean;
  nodesExplored: number;
  legalActions: number;
  children: NodeVerdict[];
  /** 极小极大结算胜方（双方都按最优对抗时）。 */
  winner: PlayerId | null;
  /** 以玩家 0 为视角的效用：胜 +1 / 和 0 / 负 -1。 */
  utilityP0: number;
  leaves: number;
  p0MetLeaves: number;
  p1MetLeaves: number;
  p0WinLeaves: number;
  p1WinLeaves: number;
  drawLeaves: number;
  move?: NodeMove;
  snapshot?: DuelSnapshot;
}

export interface CandidateAnalysis {
  ordinal: number;
  move: NodeMove;
  /** 提出该应手的一方（树根行动方）。 */
  focus: PlayerId;
  classification: CandidateClass;
  complete: boolean;
  /** 紧邻的对方合法应手中，极小极大仍保留 focus 必胜的数量。 */
  forcedReplies: number;
  /** 紧邻的对方合法应手中，子树内存在至少一条 focus 取胜叶路的数量（合作路线粒度）。 */
  possibleReplies: number;
  /** 对方全部合法应手数。 */
  replyCount: number;
  exploredReplies: number;
  verdict: NodeVerdict;
}

export function focusWinLeafCount(verdict: NodeVerdict, focus: PlayerId): number {
  return focus === 0 ? verdict.p0WinLeaves : verdict.p1WinLeaves;
}

export function focusGoalLeafCount(verdict: NodeVerdict, focus: PlayerId): number {
  return focus === 0 ? verdict.p0MetLeaves : verdict.p1MetLeaves;
}

export interface AnalysisResult {
  status: 'complete' | 'truncated';
  maxNodes: number;
  nodesExplored: number;
  root: NodeVerdict;
  verdicts: Map<string, NodeVerdict>;
  candidates: CandidateAnalysis[];
}

export function pathKey(path: readonly number[]): string {
  return path.join('/');
}

export interface ResolvedPath {
  state: RootState;
  steps: NodeMove[];
}

/** 把树中的一条路径（每步是合法动作表的序号）还原为真实局面。 */
export function resolvePath(root: RootState, config: DuelConfig, path: readonly number[]): ResolvedPath | null {
  const actions = listLegalActions(config);
  let grid = [...root.grid];
  const used: [number, number] = [root.used[0], root.used[1]];
  let turn: PlayerId = root.turn;
  const steps: NodeMove[] = [];
  for (const ordinal of path) {
    const action = actions[ordinal];
    if (!action) return null;
    const before = (grid[action.index] === 1 ? 1 : 0) as 0 | 1;
    grid = toggleCell(grid, action.index);
    const after = (before === 1 ? 0 : 1) as 0 | 1;
    used[turn] += 1;
    steps.push({ ordinal, action, player: turn, before, after });
    turn = (1 - turn) as PlayerId;
  }
  return { state: { grid, used, turn }, steps };
}

const utilityOf = (winner: PlayerId | null): number => (winner === 0 ? 1 : winner === 1 ? -1 : 0);

/**
 * 对当前局面构建【所有合法对方应手】的应对树并做对抗分析。
 *
 * 搜索是有界的：触及 maxNodes 后未展开的分支标记 truncated，
 * 相关候选只能得到 'incomplete'（搜索尚未完成），绝不能被报成必胜。
 * 单个高分演化线只影响叶节点证据计数，不参与保证性结论。
 */
export function analyzeDuel(root: RootState, config: DuelConfig, maxNodes: number): AnalysisResult {
  const actions = listLegalActions(config);
  const verdicts = new Map<string, NodeVerdict>();
  const snapshotCache = new Map<string, DuelSnapshot>();
  let nodesExplored = 0;

  const snapshotFor = (grid: number[]): DuelSnapshot => {
    const key = grid.join('');
    const cached = snapshotCache.get(key);
    if (cached) return cached;
    const snapshot = simulateDuel(grid, config);
    snapshotCache.set(key, snapshot);
    return snapshot;
  };

  function explore(state: RootState, path: number[], move?: NodeMove): NodeVerdict {
    const key = pathKey(path);
    nodesExplored += 1;
    const terminal = state.used[state.turn] >= config.budgets[state.turn];

    if (terminal) {
      const snapshot = snapshotFor(state.grid);
      const verdict: NodeVerdict = {
        key, path: [...path], depth: path.length, turn: state.turn, terminal: true,
        complete: true, truncated: false, nodesExplored: 1, legalActions: 0, children: [],
        winner: snapshot.winner, utilityP0: utilityOf(snapshot.winner), leaves: 1,
        p0MetLeaves: snapshot.met[0] ? 1 : 0,
        p1MetLeaves: snapshot.met[1] ? 1 : 0,
        p0WinLeaves: snapshot.winner === 0 ? 1 : 0,
        p1WinLeaves: snapshot.winner === 1 ? 1 : 0,
        drawLeaves: snapshot.winner === null ? 1 : 0,
        move, snapshot,
      };
      verdicts.set(key, verdict);
      return verdict;
    }

    const children: NodeVerdict[] = [];
    let truncated = false;
    for (let ordinal = 0; ordinal < actions.length; ordinal++) {
      if (nodesExplored >= maxNodes) {
        truncated = true;
        break;
      }
      const action = actions[ordinal];
      const before = (state.grid[action.index] === 1 ? 1 : 0) as 0 | 1;
      const nextGrid = toggleCell(state.grid, action.index);
      const used: [number, number] = [state.used[0], state.used[1]];
      used[state.turn] += 1;
      const childMove: NodeMove = { ordinal, action, player: state.turn, before, after: (before === 1 ? 0 : 1) as 0 | 1 };
      const childPath = [...path, ordinal];
      const child = explore({ grid: nextGrid, used, turn: (1 - state.turn) as PlayerId }, childPath, childMove);
      children.push(child);
    }

    const complete = !truncated && children.every(child => child.complete);
    let winner: PlayerId | null = null;
    if (children.length > 0) {
      const utilities = children.map(child => child.utilityP0);
      const value = state.turn === 0 ? Math.max(...utilities) : Math.min(...utilities);
      winner = value === 1 ? 0 : value === -1 ? 1 : null;
    }

    const verdict: NodeVerdict = {
      key, path: [...path], depth: path.length, turn: state.turn, terminal: false,
      complete, truncated: truncated || children.some(child => child.truncated),
      nodesExplored: 1 + children.reduce((sum, child) => sum + child.nodesExplored, 0),
      legalActions: actions.length,
      children,
      winner, utilityP0: utilityOf(winner),
      leaves: children.reduce((sum, child) => sum + child.leaves, 0),
      p0MetLeaves: children.reduce((sum, child) => sum + child.p0MetLeaves, 0),
      p1MetLeaves: children.reduce((sum, child) => sum + child.p1MetLeaves, 0),
      p0WinLeaves: children.reduce((sum, child) => sum + child.p0WinLeaves, 0),
      p1WinLeaves: children.reduce((sum, child) => sum + child.p1WinLeaves, 0),
      drawLeaves: children.reduce((sum, child) => sum + child.drawLeaves, 0),
      move,
    };
    verdicts.set(key, verdict);
    return verdict;
  }

  const rootVerdict = explore({ grid: [...root.grid], used: [root.used[0], root.used[1]], turn: root.turn }, []);
  const focus = rootVerdict.turn;

  const candidates: CandidateAnalysis[] = rootVerdict.children.map(child => {
    const classification = classifyCandidate(child, focus);
    const forcedReplies = child.complete ? child.children.filter(reply => reply.winner === focus).length : 0;
    const possibleReplies = child.complete ? child.children.filter(reply => focusWinLeafCount(reply, focus) > 0).length : 0;
    return {
      ordinal: child.path[child.path.length - 1] ?? 0,
      move: child.move as NodeMove,
      focus,
      classification,
      complete: child.complete,
      forcedReplies,
      possibleReplies,
      replyCount: child.legalActions,
      exploredReplies: child.children.length,
      verdict: child,
    };
  });

  return {
    status: rootVerdict.complete ? 'complete' : 'truncated',
    maxNodes,
    nodesExplored,
    root: rootVerdict,
    verdicts,
    candidates,
  };
}

export function classifyCandidate(candidate: NodeVerdict, focus: PlayerId): CandidateClass {
  if (!candidate.complete) return 'incomplete';
  // 极小极大下仍能取胜：存在我方后续对策，对所有对方应手都成立。
  if (candidate.winner === focus) return 'guaranteed';
  // 否则统计紧邻的对方应手中，有多少条分支内存在至少一条取胜叶路。
  const possibleReplies = candidate.children.filter(reply => focusWinLeafCount(reply, focus) > 0).length;
  if (possibleReplies === 1) return 'cooperative';
  if (possibleReplies === 0) return 'refuted';
  return 'routes';
}

export const CLASS_LABEL: Record<CandidateClass, string> = {
  guaranteed: '保证达成',
  cooperative: '仅一条合作路线',
  routes: '多条路线·对手可破',
  refuted: '应手可破解',
  incomplete: '搜索尚未完成',
};

export const CLASS_HINT: Record<CandidateClass, string> = {
  guaranteed: '完整搜索覆盖全部合法延续：无论对方如何应手，我方都有对策并按锁定结算规则取胜。',
  cooperative: '完整搜索下，所有对方应手中恰有一条仍保留我方取胜路线；对方若选其他应手即可破坏。单条高分演化不是必胜。',
  routes: '存在不止一条可达成路线，但对手仍有至少一个破解应手，最优对抗下无法保证取胜。',
  refuted: '完整搜索覆盖全部应手：对手存在对策使我方无法按结算规则取胜。可查看各应手分支寻找更好的开局。',
  incomplete: '应对树搜索触及节点预算，尚未覆盖全部合法应手；当前任何高分路线都只是局部证据，不能判定为必胜。可提高搜索预算后重算。',
};
