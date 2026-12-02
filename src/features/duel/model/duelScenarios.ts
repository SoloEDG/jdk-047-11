import { emptyGrid } from '../../../shared/grid';
import { defaultRule } from '../../rules/model/presets';
import type { Grid, Rule } from '../../../shared/types';
import type { DuelConfig, DuelEventKind, Rect, TieRule } from './duelTypes';
import { COUPLING_SEED_8, MICRO_SEED_8, RICH_SEED_8 } from './duelSeeds';

export type ZonePresetId = 'nw' | 'ne' | 'sw' | 'se' | 'innerNw' | 'innerSe' | 'center' | 'full' | 'custom';
export type SeedKind = 'tuned' | 'micro' | 'coupling' | 'structures' | 'gliders' | 'random' | 'empty';

export interface TargetDraft {
  beat: number;
  zonePreset: ZonePresetId;
  kind: DuelEventKind;
  need: number;
  customZone: Rect;
}

export interface DuelDraft {
  scenarioId: string;
  name: string;
  size: number;
  rule: Rule;
  seedKind: SeedKind;
  randomSeed: number;
  actionArea: Rect;
  budgets: [number, number];
  targets: [TargetDraft, TargetDraft];
  tieRule: TieRule;
}

export const ZONE_PRESET_LABELS: Record<ZonePresetId, string> = {
  nw: '左上象限',
  ne: '右上象限',
  sw: '左下象限',
  se: '右下象限',
  innerNw: '左上内区',
  innerSe: '右下内区',
  center: '中央区',
  full: '整个棋盘',
  custom: '自定义矩形',
};

export function zoneRect(preset: ZonePresetId, size: number, custom: Rect): Rect {
  const half = Math.floor(size / 2);
  switch (preset) {
    case 'nw': return { x0: 0, y0: 0, x1: half - 1, y1: half - 1 };
    case 'ne': return { x0: half, y0: 0, x1: size - 1, y1: half - 1 };
    case 'sw': return { x0: 0, y0: half, x1: half - 1, y1: size - 1 };
    case 'se': return { x0: half, y0: half, x1: size - 1, y1: size - 1 };
    case 'innerNw': return { x0: 1, y0: 1, x1: half + 1, y1: half + 1 };
    case 'innerSe': return { x0: half - 1, y0: half - 1, x1: size - 2, y1: size - 2 };
    case 'center': return { x0: Math.floor(size / 2) - 1, y0: Math.floor(size / 2) - 1, x1: Math.floor(size / 2) + 1, y1: Math.floor(size / 2) + 1 };
    case 'full': return { x0: 0, y0: 0, x1: size - 1, y1: size - 1 };
    case 'custom': return clampRect(custom, size);
  }
}

export function clampRect(rect: Rect, size: number): Rect {
  const x0 = Math.max(0, Math.min(size - 1, Math.round(rect.x0)));
  const y0 = Math.max(0, Math.min(size - 1, Math.round(rect.y0)));
  const x1 = Math.max(0, Math.min(size - 1, Math.round(rect.x1)));
  const y1 = Math.max(0, Math.min(size - 1, Math.round(rect.y1)));
  return { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) };
}

export function centerRect(size: number, width: number, height = width): Rect {
  const x0 = Math.floor((size - width) / 2);
  const y0 = Math.floor((size - height) / 2);
  return { x0, y0, x1: x0 + width - 1, y1: y0 + height - 1 };
}

const BLOCK = [[0, 0], [1, 0], [0, 1], [1, 1]];
const BLINKER_H = [[0, 0], [1, 0], [2, 0]];
const GLIDER = [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]];
const BEEHIVE = [[1, 0], [2, 0], [0, 1], [3, 1], [1, 2], [2, 2]];

function stamp(grid: Grid, size: number, ox: number, oy: number, points: number[][]) {
  for (const [dx, dy] of points) {
    const x = ox + dx;
    const y = oy + dy;
    if (x >= 0 && x < size && y >= 0 && y < size) grid[y * size + x] = 1;
  }
}

/** 默认对决种子：经穷举校准，见 duelSeeds.ts。 */
export const TUNED_SEED_8: number[] = RICH_SEED_8;

export function makeDuelSeed(kind: SeedKind, size: number, randomSeed = 47): Grid {
  if (kind === 'tuned' && size === 8) return [...RICH_SEED_8];
  if (kind === 'micro' && size === 8) return [...MICRO_SEED_8];
  if (kind === 'coupling' && size === 8) return [...COUPLING_SEED_8];
  const grid = emptyGrid(size);
  if (kind === 'empty') return grid;
  if (kind === 'random') {
    let state = randomSeed >>> 0;
    for (let i = 0; i < grid.length; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      grid[i] = state / 4294967296 < 0.22 ? 1 : 0;
    }
    return grid;
  }
  if (kind === 'gliders') {
    stamp(grid, size, Math.max(0, Math.floor(size / 4) - 1), Math.max(0, Math.floor(size / 4) - 1), GLIDER);
    stamp(grid, size, Math.floor(size * 0.55), Math.max(0, Math.floor(size / 5)), GLIDER);
    stamp(grid, size, Math.max(0, Math.floor(size / 5)), Math.floor(size * 0.58), GLIDER);
    return grid;
  }
  // structures：方块 / 闪烁器 / 蜂巢 / 滑翔机，围绕中央动作区
  const c = Math.floor(size / 2);
  stamp(grid, size, c - 2, c - 3, BLOCK);
  stamp(grid, size, c + 1, c - 2, BLINKER_H);
  stamp(grid, size, c - 3, c + 1, BLINKER_H);
  stamp(grid, size, c + 1, c + 2, BEEHIVE);
  stamp(grid, size, c - 1, c - 1, GLIDER);
  stamp(grid, size, c - 4, c - 4, BLOCK);
  stamp(grid, size, c + 3, c + 3, BLOCK);
  return grid;
}

export function defaultDuelDraft(): DuelDraft {
  return {
    scenarioId: 'crossbeat',
    name: '远近交错 · 默认对局',
    size: 8,
    rule: structuredClone(defaultRule),
    seedKind: 'tuned',
    randomSeed: 47,
    actionArea: centerRect(8, 3),
    budgets: [2, 2],
    targets: [
      { beat: 5, zonePreset: 'innerNw', kind: 'birth', need: 1, customZone: { x0: 1, y0: 1, x1: 5, y1: 5 } },
      { beat: 2, zonePreset: 'innerSe', kind: 'death', need: 2, customZone: { x0: 3, y0: 3, x1: 6, y1: 6 } },
    ],
    tieRule: 'draw',
  };
}

export interface ScenarioPreset {
  id: string;
  name: string;
  summary: string;
  build: () => DuelDraft;
}

export const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: 'crossbeat',
    name: '远近交错',
    summary: '8×8 · 中央 3×3 动作区 · 各 2 次预算。玩家一争第 5 拍左上内区出生，玩家二争第 2 拍右下内区消亡；一格可同时牵动远、近两个音型。完整应对树仅约 7.4k 节点。',
    build: defaultDuelDraft,
  },
  {
    id: 'nearclash',
    name: '近拍交锋',
    summary: '8×8 · 中央 4×4 动作区 · 各 2 次预算。双方都在第 2 拍、重叠内区争夺相反事件（出生 vs 消亡，各需 2 个），完整树约 6.9 万节点。',
    build: () => ({
      ...defaultDuelDraft(),
      scenarioId: 'nearclash',
      name: '近拍交锋',
      seedKind: 'structures',
      actionArea: centerRect(8, 4),
      targets: [
        { beat: 2, zonePreset: 'innerNw', kind: 'birth', need: 2, customZone: { x0: 1, y0: 1, x1: 5, y1: 5 } },
        { beat: 2, zonePreset: 'innerSe', kind: 'death', need: 2, customZone: { x0: 2, y0: 2, x1: 6, y1: 6 } },
      ],
      tieRule: 'firstWins',
    }),
  },
  {
    id: 'longgame',
    name: '远拍布局',
    summary: '10×10 · 中央 3×3 动作区 · 各 3 次预算。玩家一争第 6 拍出生，玩家二争第 3 拍消亡；全树约 60 万节点，默认搜索预算下会如实显示“搜索尚未完成”，可加深重算。',
    build: () => ({
      ...defaultDuelDraft(),
      scenarioId: 'longgame',
      name: '远拍布局',
      size: 10,
      seedKind: 'structures',
      actionArea: centerRect(10, 3),
      budgets: [3, 3],
      targets: [
        { beat: 6, zonePreset: 'innerNw', kind: 'birth', need: 1, customZone: { x0: 1, y0: 1, x1: 6, y1: 6 } },
        { beat: 3, zonePreset: 'innerSe', kind: 'death', need: 1, customZone: { x0: 4, y0: 4, x1: 8, y1: 8 } },
      ],
    }),
  },
  {
    id: 'coop-micro',
    name: '单线合作微局',
    summary: '8×8 · 中央 2×2 动作区 · 各 1 次预算，全树仅 21 节点。某个开局应手只有一条合作路线（对手必须走 (4,4) 才取胜），另有被破解与多路线应手；可完整对照三种判断。',
    build: () => ({
      ...defaultDuelDraft(),
      scenarioId: 'coop-micro',
      name: '单线合作微局',
      seedKind: 'micro',
      actionArea: { x0: 3, y0: 3, x1: 4, y1: 4 },
      budgets: [1, 1],
      targets: [
        { beat: 5, zonePreset: 'custom', kind: 'birth', need: 1, customZone: { x0: 2, y0: 2, x1: 5, y1: 5 } },
        { beat: 3, zonePreset: 'innerSe', kind: 'death', need: 1, customZone: { x0: 3, y0: 3, x1: 6, y1: 6 } },
      ],
      tieRule: 'draw',
    }),
  },
  {
    id: 'empty',
    name: '空白棋盘',
    summary: '8×8 空盘 · 中央 4×4 动作区 · 各 2 次预算。所有细胞都来自双方落子，适合从零推演；目标需要相应提高阈值才有事件。',
    build: () => ({
      ...defaultDuelDraft(),
      scenarioId: 'empty',
      name: '空白棋盘',
      seedKind: 'empty',
      actionArea: centerRect(8, 4),
      targets: [
        { beat: 3, zonePreset: 'center', kind: 'birth', need: 2, customZone: centerRect(8, 5) },
        { beat: 3, zonePreset: 'center', kind: 'death', need: 1, customZone: centerRect(8, 5) },
      ],
    }),
  },
];

export function createDuelConfig(draft: DuelDraft): DuelConfig {
  const size = Math.round(draft.size);
  const actionArea = clampRect(draft.actionArea, size);
  const targets: [DuelConfig['targets'][number], DuelConfig['targets'][number]] = [
    {
      beat: Math.max(1, Math.min(12, Math.round(draft.targets[0].beat))),
      zone: zoneRect(draft.targets[0].zonePreset, size, draft.targets[0].customZone),
      kind: draft.targets[0].kind,
      need: Math.max(1, Math.min(9, Math.round(draft.targets[0].need))),
    },
    {
      beat: Math.max(1, Math.min(12, Math.round(draft.targets[1].beat))),
      zone: zoneRect(draft.targets[1].zonePreset, size, draft.targets[1].customZone),
      kind: draft.targets[1].kind,
      need: Math.max(1, Math.min(9, Math.round(draft.targets[1].need))),
    },
  ];
  return {
    version: 1,
    id: crypto.randomUUID(),
    name: draft.name.trim() || '未命名二重奏',
    size,
    rule: structuredClone(draft.rule),
    seed: makeDuelSeed(draft.seedKind, size, draft.randomSeed),
    actionArea,
    budgets: [
      Math.max(1, Math.min(6, Math.round(draft.budgets[0]))),
      Math.max(1, Math.min(6, Math.round(draft.budgets[1]))),
    ],
    targets,
    tieRule: draft.tieRule,
    scenarioId: draft.scenarioId,
    createdAt: new Date().toISOString(),
  };
}

export const SEARCH_CAP_OPTIONS: { label: string; cap: number; hint: string }[] = [
  { label: '标准搜索', cap: 120_000, hint: '最多展开 12 万节点；微局、默认远近交错与近拍交锋均可穷尽' },
  { label: '深入搜索', cap: 300_000, hint: '最多 30 万节点，覆盖更大的动作区与预算' },
  { label: '极限搜索', cap: 900_000, hint: '最多 90 万节点，可穷尽远拍布局全树（约 60 万节点），可能需要数秒' },
];
