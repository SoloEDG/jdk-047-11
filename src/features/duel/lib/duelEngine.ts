import { evolve } from '../../../features/grid/lib/evolve';
import type { Grid } from '../../../shared/types';
import type {
  DuelConfig,
  DuelMove,
  DuelSnapshot,
  DuelTarget,
  LegalAction,
  PlayerId,
  Rect,
  RootState,
  TargetCheck,
  TieRule,
} from '../model/duelTypes';

export function rectContains(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x0 && x <= rect.x1 && y >= rect.y0 && y <= rect.y1;
}

export function rectCells(rect: Rect, size: number): number[] {
  const cells: number[] = [];
  for (let y = Math.max(0, rect.y0); y <= Math.min(size - 1, rect.y1); y++) {
    for (let x = Math.max(0, rect.x0); x <= Math.min(size - 1, rect.x1); x++) {
      cells.push(y * size + x);
    }
  }
  return cells;
}

/** 限定区域内的每一个格子都是合法应手：可以增（0→1）也可以删（1→0）。 */
export function listLegalActions(config: DuelConfig): LegalAction[] {
  return rectCells(config.actionArea, config.size)
    .sort((a, b) => a - b)
    .map(index => ({ index, x: index % config.size, y: Math.floor(index / config.size) }));
}

export function toggleCell(grid: Grid, index: number): Grid {
  const next = [...grid];
  next[index] = next[index] === 1 ? 0 : 1;
  return next;
}

export function usedBudgets(moves: DuelMove[]): [number, number] {
  const used: [number, number] = [0, 0];
  for (const move of moves) used[move.player]++;
  return used;
}

/** 严格轮流（先手 P0 起），根据已走步数推算当前行动方。 */
export function turnAfterMoves(moves: DuelMove[]): PlayerId {
  return (moves.length % 2) as PlayerId;
}

export function isTerminal(config: DuelConfig, used: [number, number], turn: PlayerId): boolean {
  return used[turn] >= config.budgets[turn];
}

/** 由对局输入重算当前局面——重新打开对局时所有判断都从这里重算。 */
export function replayMoves(config: DuelConfig, moves: DuelMove[]): RootState {
  let grid = [...config.seed];
  const used: [number, number] = [0, 0];
  for (const move of moves) {
    grid = toggleCell(grid, move.index);
    used[move.player]++;
  }
  return { grid, used, turn: turnAfterMoves(moves) };
}

export function stateAtPrefix(config: DuelConfig, moves: DuelMove[], prefix: number): RootState {
  return replayMoves(config, moves.slice(0, prefix));
}

export function settleOutcome(met: [boolean, boolean], tieRule: TieRule): { winner: PlayerId | null; reason: string } {
  const [m0, m1] = met;
  if (m0 && m1) {
    if (tieRule === 'firstWins') return { winner: 0, reason: '双方同时达成音型，按预选和局规则判先手（玩家一）胜。' };
    if (tieRule === 'secondWins') return { winner: 1, reason: '双方同时达成音型，按预选和局规则判后手（玩家二）胜。' };
    return { winner: null, reason: '双方同时达成音型，按预选和局规则判和。' };
  }
  if (m0) return { winner: 0, reason: '玩家一达成自己的锁定音型，玩家二未达成，玩家一胜。' };
  if (m1) return { winner: 1, reason: '玩家二达成自己的锁定音型，玩家一未达成，玩家二胜。' };
  return { winner: null, reason: '双方均未达成锁定音型，判和。' };
}

function checkTarget(player: PlayerId, target: DuelTarget, stepEvents: DuelSnapshot['stepEvents']): TargetCheck {
  const events = stepEvents[target.beat - 1] ?? [];
  const hits = events.filter(event => event.kind === target.kind && rectContains(target.zone, event.x, event.y));
  return {
    player,
    target,
    count: hits.length,
    need: target.need,
    met: hits.length >= target.need,
    hitIndices: hits.map(event => event.index),
  };
}

/**
 * 从给定局面按锁定规则演化到最远拍点，并按【真实事件】判分。
 * 不读取任何声部静音或节奏门：已静音区域照样产生出生/消亡事件并计入判分。
 */
export function simulateDuel(grid: Grid, config: DuelConfig): DuelSnapshot {
  const maxBeat = Math.max(...config.targets.map(target => target.beat));
  const grids: Grid[] = [[...grid]];
  const stepEvents: DuelSnapshot['stepEvents'] = [];
  let current = [...grid];
  for (let step = 1; step <= maxBeat; step++) {
    const output = evolve(current, config.size, config.rule);
    current = output.grid;
    grids.push([...current]);
    stepEvents.push(output.events);
  }
  const checks: TargetCheck[] = [
    checkTarget(0, config.targets[0], stepEvents),
    checkTarget(1, config.targets[1], stepEvents),
  ];
  const met: [boolean, boolean] = [checks[0].met, checks[1].met];
  const settlement = settleOutcome(met, config.tieRule);
  return { grids, stepEvents, checks, met, winner: settlement.winner, reason: settlement.reason, maxBeat };
}
