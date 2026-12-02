import type { CellEvent, Grid, Rule } from '../../../shared/types';

/** 对抗式细胞二重奏：双方共用同一棋盘，轮流在限定区域内增删细胞。 */
export type PlayerId = 0 | 1;
export type DuelEventKind = 'birth' | 'death';

/** 闭区间矩形（含边界），坐标以格子为单位。 */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 开局锁定的一方音型目标：在第 beat 拍（第 beat 次演化产生的事件）于 zone 内出现至少 need 个 kind 事件。 */
export interface DuelTarget {
  beat: number;
  zone: Rect;
  kind: DuelEventKind;
  need: number;
}

/** 双方同时达标（或均未达标）时预先选择的结算规则。 */
export type TieRule = 'draw' | 'firstWins' | 'secondWins';

export interface DuelConfig {
  version: 1;
  id: string;
  name: string;
  size: number;
  rule: Rule;
  /** 开局锁定的初始棋盘。 */
  seed: Grid;
  /** 允许增删细胞的限定区域（所有其中的格子都是合法应手）。 */
  actionArea: Rect;
  /** 每方动作预算（增/删一次消耗 1）。 */
  budgets: [number, number];
  /** 各方锁定的音型目标；targets[0] 为先手，targets[1] 为后手。 */
  targets: [DuelTarget, DuelTarget];
  tieRule: TieRule;
  scenarioId: string;
  createdAt: string;
}

/** 一次真实落子（增或删一个格子）。 */
export interface DuelMove {
  ply: number;
  player: PlayerId;
  index: number;
  x: number;
  y: number;
  before: 0 | 1;
  after: 0 | 1;
  /** 落子后双方剩余预算。 */
  budgetAfter: [number, number];
  at: string;
}

export interface TargetCheck {
  player: PlayerId;
  target: DuelTarget;
  /** 该拍该区域内与目标同类型的真实事件数（不受静音/节奏门影响）。 */
  count: number;
  need: number;
  met: boolean;
  /** 命中的事件下标，便于试听与高亮。 */
  hitIndices: number[];
}

/** 从某个局面完整演化到最远拍点的结果。 */
export interface DuelSnapshot {
  /** grids[0] 为输入局面，grids[step] 为第 step 次演化后的网格。 */
  grids: Grid[];
  /** stepEvents[step - 1] 为第 step 拍过渡产生的全部事件。 */
  stepEvents: CellEvent[][];
  checks: TargetCheck[];
  /** 每方是否达成自己锁定的全部目标（当前每方一个目标）。 */
  met: [boolean, boolean];
  /** 按预选和局规则结算后的胜方；null 为和局。 */
  winner: PlayerId | null;
  reason: string;
  /** 最远拍点。 */
  maxBeat: number;
}

export interface DuelSettlement {
  at: string;
  winner: PlayerId | null;
  reason: string;
  /** 终局快照（含逐拍事件与判分），随对局一起保存。 */
  snapshot: DuelSnapshot;
}

export type DuelStatus = 'playing' | 'finished';

export interface DuelRecord {
  version: 1;
  id: string;
  name: string;
  created: string;
  updated: string;
  config: DuelConfig;
  moves: DuelMove[];
  status: DuelStatus;
  settlement?: DuelSettlement;
}

/** 分析结论的三态（外加两种更细的完整搜索结论）。 */
export type CandidateClass =
  | 'guaranteed' // 保证达成：搜索完整，无论对方如何应手都能结算取胜
  | 'cooperative' // 仅有一条合作路线：完整搜索下恰有一个对方应手保留取胜路线
  | 'routes' // 存在多条可达成应手，但对手仍有破解应手
  | 'refuted' // 完整搜索：所有对方应手均可破解
  | 'incomplete'; // 搜索尚未完成：触及节点预算，不能下必胜结论

export interface LegalAction {
  index: number;
  x: number;
  y: number;
}

export interface RootState {
  grid: Grid;
  used: [number, number];
  turn: PlayerId;
}
