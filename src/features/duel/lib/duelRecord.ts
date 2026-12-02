import { gridHash } from '../../../shared/grid';
import type { Grid } from '../../../shared/types';
import {
  isTerminal,
  listLegalActions,
  replayMoves,
  simulateDuel,
} from './duelEngine';
import type { DuelConfig, DuelMove, DuelRecord, DuelSettlement, PlayerId } from '../model/duelTypes';

export function createDuelRecord(config: DuelConfig, name?: string): DuelRecord {
  const now = new Date().toISOString();
  return {
    version: 1,
    id: crypto.randomUUID(),
    name: name ?? config.name,
    created: now,
    updated: now,
    config,
    moves: [],
    status: 'playing',
  };
}

export function currentGrid(record: DuelRecord): Grid {
  return replayMoves(record.config, record.moves).grid;
}

export function currentTurn(record: DuelRecord): PlayerId {
  return replayMoves(record.config, record.moves).turn;
}

/** 提交一次真实落子：记录双方输入、预算变化；终局时重算目标结算。 */
export function commitDuelMove(record: DuelRecord, index: number, at = new Date().toISOString()): DuelRecord {
  if (record.status !== 'playing') throw new Error('对局已结束，不能继续落子');
  const config = record.config;
  const state = replayMoves(config, record.moves);
  const player = state.turn;
  if (isTerminal(config, state.used, player)) throw new Error('当前玩家动作预算已用完');
  const action = listLegalActions(config).find(item => item.index === index);
  if (!action) throw new Error('只能在开局锁定的限定区域内增删细胞');

  const before = (state.grid[index] === 1 ? 1 : 0) as 0 | 1;
  const after = (before === 1 ? 0 : 1) as 0 | 1;
  const budgetAfter: [number, number] = [state.used[0], state.used[1]];
  budgetAfter[player] += 1;

  const move: DuelMove = {
    ply: record.moves.length,
    player,
    index,
    x: action.x,
    y: action.y,
    before,
    after,
    budgetAfter,
    at,
  };
  const moves = [...record.moves, move];
  const nextState = replayMoves(config, moves);
  const finished = isTerminal(config, nextState.used, nextState.turn);
  const updated: DuelRecord = { ...record, moves, updated: at };
  if (finished) {
    const snapshot = simulateDuel(nextState.grid, config);
    const settlement: DuelSettlement = { at, winner: snapshot.winner, reason: snapshot.reason, snapshot };
    return { ...updated, status: 'finished', settlement };
  }
  return updated;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isInt = (value: unknown, low: number, high: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high;
const isRect = (value: unknown, size: number): boolean => {
  if (!isObject(value)) return false;
  const { x0, y0, x1, y1 } = value;
  return isInt(x0, 0, size - 1) && isInt(y0, 0, size - 1) && isInt(x1, 0, size - 1) && isInt(y1, 0, size - 1)
    && x0 <= x1 && y0 <= y1;
};

/**
 * 校验对局存档，并通过重放走子【重算】每一步与终局结算。
 * 不信任存档中的 budgetAfter / settlement：一切判断都可由输入与锁定配置复算。
 */
export function validateDuelRecord(value: unknown): asserts value is DuelRecord {
  if (!isObject(value) || value.version !== 1) throw new Error('不是受支持的对抗二重奏存档');
  if (typeof value.id !== 'string' || !value.id || value.id.length > 100) throw new Error('对局编号缺失');
  if (typeof value.name !== 'string' || value.name.length > 100) throw new Error('对局名称非法');
  if (typeof value.created !== 'string' || !Number.isFinite(Date.parse(value.created))) throw new Error('创建时间非法');
  if (typeof value.updated !== 'string' || !Number.isFinite(Date.parse(value.updated))) throw new Error('更新时间非法');
  if (value.status !== 'playing' && value.status !== 'finished') throw new Error('对局状态非法');

  const configValue = value.config;
  if (!isObject(configValue)) throw new Error('缺少锁定配置');
  const size = configValue.size;
  if (!isInt(size, 6, 16)) throw new Error('棋盘尺寸不受支持');
  if (!Array.isArray(configValue.seed) || configValue.seed.length !== size * size
    || !configValue.seed.every(cell => cell === 0 || cell === 1)) throw new Error('锁定初始棋盘损坏');
  if (!isRect(configValue.actionArea, size)) throw new Error('限定区域非法');
  if (!Array.isArray(configValue.budgets) || configValue.budgets.length !== 2
    || !configValue.budgets.every(budget => isInt(budget, 1, 6))) throw new Error('动作预算非法');
  if (!Array.isArray(configValue.targets) || configValue.targets.length !== 2) throw new Error('目标必须为双方各一个');
  for (const target of configValue.targets) {
    if (!isObject(target) || !isInt(target.beat, 1, 12) || !isInt(target.need, 1, 9)
      || (target.kind !== 'birth' && target.kind !== 'death') || !isRect(target.zone, size)) {
      throw new Error('拍点目标非法');
    }
  }
  if (!['draw', 'firstWins', 'secondWins'].includes(String(configValue.tieRule))) throw new Error('和局规则非法');
  const rule = configValue.rule;
  if (!isObject(rule) || !Array.isArray(rule.birth) || !Array.isArray(rule.survive)
    || !rule.birth.every(n => isInt(n, 0, 8)) || !rule.survive.every(n => isInt(n, 0, 8))
    || !['wrap', 'wall'].includes(String(rule.boundary))) throw new Error('演化规则非法');

  if (!Array.isArray(value.moves) || value.moves.length > 12) throw new Error('走子记录过长');
  const record = value as unknown as DuelRecord;
  const config = record.config;
  const legalIndices = new Set(listLegalActions(config).map(action => action.index));
  const grid = [...config.seed];
  const used: [number, number] = [0, 0];
  for (let i = 0; i < record.moves.length; i++) {
    const move = record.moves[i];
    if (!isObject(move) || move.ply !== i) throw new Error(`第 ${i + 1} 手序号非法`);
    const expectedPlayer = (i % 2) as PlayerId;
    if (move.player !== expectedPlayer) throw new Error(`第 ${i + 1} 手行动方轮换错误`);
    if (typeof move.index !== 'number' || !legalIndices.has(move.index)) throw new Error(`第 ${i + 1} 手不在限定区域内`);
    if (move.x !== move.index % size || move.y !== Math.floor(move.index / size)) throw new Error(`第 ${i + 1} 手坐标错误`);
    if (move.before !== grid[move.index] || (move.before !== 0 && move.before !== 1)) throw new Error(`第 ${i + 1} 手落子前状态错误`);
    const expectedAfter = move.before === 1 ? 0 : 1;
    if (move.after !== expectedAfter) throw new Error(`第 ${i + 1} 手增删结果错误`);
    grid[move.index] = expectedAfter;
    used[expectedPlayer] += 1;
    if (!Array.isArray(move.budgetAfter) || move.budgetAfter.length !== 2
      || move.budgetAfter[0] !== used[0] || move.budgetAfter[1] !== used[1]) {
      throw new Error(`第 ${i + 1} 手预算变化记录错误`);
    }
  }

  const terminal = isTerminal(config, used, (record.moves.length % 2) as PlayerId);
  if (record.status === 'finished' && !terminal) throw new Error('存档标记已结束但预算仍可行动');
  if (record.status === 'playing' && terminal) throw new Error('存档已到终局却仍标记进行中');
  if (record.status === 'finished') {
    const settlement = record.settlement;
    if (!isObject(settlement) || !isObject(settlement.snapshot)
      || typeof settlement.reason !== 'string' || !Number.isFinite(Date.parse(settlement.at))) {
      throw new Error('缺少目标结算');
    }
    const recomputed = simulateDuel(grid, config);
    if (settlement.winner !== recomputed.winner || settlement.snapshot.winner !== recomputed.winner) {
      throw new Error('结算结果与重算不一致');
    }
    const storedHash = gridHash(settlement.snapshot.grids[recomputed.maxBeat] ?? grid);
    const recomputedHash = gridHash(recomputed.grids[recomputed.maxBeat]);
    if (storedHash !== recomputedHash) throw new Error('结算演化校验失败');
  }
}

export function parseDuelRecord(text: string): DuelRecord {
  if (text.length > 4_000_000) throw new Error('对局文件超过 4 MB');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('无法读取对局文件');
  }
  validateDuelRecord(value);
  return value;
}

/** 打开存档时总是重算终局快照，保证界面上的每个判断都来自当前规则与输入。 */
export function reopenDuelRecord(record: DuelRecord): DuelRecord {
  validateDuelRecord(record);
  if (record.status !== 'finished') return record;
  const state = replayMoves(record.config, record.moves);
  const snapshot = simulateDuel(state.grid, record.config);
  return {
    ...record,
    settlement: { at: record.settlement?.at ?? record.updated, winner: snapshot.winner, reason: snapshot.reason, snapshot },
  };
}
