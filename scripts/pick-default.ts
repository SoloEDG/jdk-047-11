/* 为默认“远近交错”场景挑选经穷举验证的种子，并写入 scripts/picked-default.json。
   目标参数与 defaultDuelDraft 完全一致：8×8、中央 3×3、各 2 预算、
   P0 第5拍 {1..5}² 出生 need1、P1 第2拍 {3..6}² 消亡 need2、draw。 */
import { writeFileSync } from 'node:fs';
import { analyzeDuel } from '../src/features/duel/lib/duelTree';
import { listLegalActions, simulateDuel, toggleCell } from '../src/features/duel/lib/duelEngine';
import { defaultRule } from '../src/features/rules/model/presets';
import { centerRect } from '../src/features/duel/model/duelScenarios';
import type { DuelConfig, Grid, PlayerId } from '../src/features/duel/model/duelTypes';

function rng(seed: number) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}
function randomSeed(density: number, seed: number): Grid {
  const r = rng(seed);
  return Array.from({ length: 64 }, () => (r() < density ? 1 : 0));
}
const BLOCK = [[0, 0], [1, 0], [0, 1], [1, 1]];
const BLINKER = [[0, 0], [1, 0], [2, 0]];
const GLIDER = [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]];
const BEEHIVE = [[1, 0], [2, 0], [0, 1], [3, 1], [1, 2], [2, 2]];
function stamp(g: Grid, ox: number, oy: number, pts: number[][]) {
  for (const [dx, dy] of pts) {
    const x = ox + dx, y = oy + dy;
    if (x >= 0 && x < 8 && y >= 0 && y < 8) g[y * 8 + x] = 1;
  }
}

function configFor(seed: Grid): DuelConfig {
  return {
    version: 1, id: 'pick', name: 'pick', size: 8,
    rule: structuredClone(defaultRule), seed: [...seed],
    actionArea: centerRect(8, 3), budgets: [2, 2],
    targets: [
      { beat: 5, zone: { x0: 1, y0: 1, x1: 5, y1: 5 }, kind: 'birth', need: 1 },
      { beat: 2, zone: { x0: 3, y0: 3, x1: 6, y1: 6 }, kind: 'death', need: 2 },
    ],
    tieRule: 'draw', scenarioId: 'crossbeat', createdAt: new Date(0).toISOString(),
  };
}

const seeds: Grid[] = [];
for (let i = 0; i < 2000; i++) {
  const seed = randomSeed(0.08 + (i % 10) * 0.022, 50000 + i);
  if (i % 6 === 0) {
    stamp(seed, 2 + (i % 3), 2 + ((i >> 2) % 3), i % 12 === 0 ? GLIDER : BLINKER);
    stamp(seed, 3 + (i % 3), 3 + (i % 2), i % 18 === 0 ? BEEHIVE : BLOCK);
  }
  seeds.push(seed);
}
// 手工组合
const combos = [
  [[1, 1, GLIDER], [2, 2, BLOCK], [4, 3, BLINKER], [3, 4, BEEHIVE]],
  [[2, 2, BLOCK], [3, 3, BLINKER], [4, 4, GLIDER]],
  [[1, 2, BLINKER], [3, 2, BEEHIVE], [4, 4, BLOCK], [2, 4, GLIDER]],
  [[2, 1, GLIDER], [1, 4, BLOCK], [4, 2, BLINKER], [5, 5, BEEHIVE]],
];
for (const combo of combos) {
  const g = Array<number>(64).fill(0);
  for (const [x, y, p] of combo as Array<[number, number, number[][]]>) stamp(g, x, y, p);
  seeds.push(g);
}

let best: { score: number; seed: Grid; classes: string[]; coupling: number; report: string } | null = null;
for (const seed of seeds) {
  const config = configFor(seed);
  const analysis = analyzeDuel({ grid: [...seed], used: [0, 0], turn: 0 as PlayerId }, config, 200_000);
  if (analysis.status !== 'complete') continue;
  const classes = analysis.candidates.map(c => c.classification);
  const counts = new Map<string, number>();
  for (const c of classes) counts.set(c, (counts.get(c) ?? 0) + 1);
  const g = counts.get('guaranteed') ?? 0;
  const c = counts.get('cooperative') ?? 0;
  const f = counts.get('refuted') ?? 0;
  const r = counts.get('routes') ?? 0;
  const base = simulateDuel(seed, config);
  let coupling = 0;
  for (const action of listLegalActions(config)) {
    const snap = simulateDuel(toggleCell(seed, action.index), config);
    if (snap.checks[0].count !== base.checks[0].count && snap.checks[1].count !== base.checks[1].count) coupling++;
  }
  if (g === 0 || coupling < 4) continue;
  // 偏好：1~3 个保证、尽量有合作/破解、耦合强、标签多样
  let score = coupling * 10;
  score += Math.min(g, 3) * 25;
  score += c * 40 + f * 5 + r * 2;
  score += new Set(classes).size * 12;
  score -= Math.max(0, g - 3) * 15;
  if (!best || score > best.score) {
    const report = analysis.candidates.map(cand => {
      const a = cand.move.action;
      return `(${a.x},${a.y}) ${cand.classification} forced=${cand.forcedReplies}/9 possible=${cand.possibleReplies}/9 winner=${cand.verdict.winner}`;
    }).join('\n');
    best = { score, seed: [...seed], classes, coupling, report };
  }
}
if (!best) { console.error('未找到满足条件的种子'); process.exit(1); }
console.log('BEST score', best.score, 'coupling', best.coupling);
console.log(best.report);
writeFileSync(new URL('./picked-default.json', import.meta.url), JSON.stringify({ seed: best.seed, classes: best.classes, coupling: best.coupling }, null, 2));
console.log('wrote scripts/picked-default.json');
