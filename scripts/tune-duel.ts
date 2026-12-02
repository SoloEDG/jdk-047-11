/* 校准默认对决种子与参数：寻找根候选中同时出现 保证达成/仅一条合作路线/被破解 且存在跨拍耦合的局面。
   运行：npx tsx scripts/tune-duel.ts */
import { analyzeDuel } from '../src/features/duel/lib/duelTree';
import { listLegalActions, simulateDuel, toggleCell } from '../src/features/duel/lib/duelEngine';
import { defaultRule } from '../src/features/rules/model/presets';
import { TUNED_SEED_8, centerRect } from '../src/features/duel/model/duelScenarios';
import type { DuelConfig, Grid, PlayerId, TieRule } from '../src/features/duel/model/duelTypes';

function makeConfig(seed: Grid, variant: Variant): DuelConfig {
  return {
    version: 1, id: 'tune', name: 'tune', size: 8,
    rule: structuredClone(defaultRule),
    seed: [...seed],
    actionArea: centerRect(8, 3),
    budgets: [2, 2],
    targets: [
      { beat: variant.beat0, zone: { x0: 1, y0: 1, x1: 5, y1: 5 }, kind: 'birth', need: variant.need0 },
      { beat: variant.beat1, zone: { x0: 3, y0: 3, x1: 6, y1: 6 }, kind: 'death', need: variant.need1 },
    ],
    tieRule: variant.tie,
    scenarioId: 'tune',
    createdAt: new Date(0).toISOString(),
  };
}

interface Variant { beat0: number; beat1: number; need0: number; need1: number; tie: TieRule }
const VARIANTS: Variant[] = [
  { beat0: 5, beat1: 2, need0: 1, need1: 1, tie: 'draw' },
  { beat0: 5, beat1: 2, need0: 2, need1: 1, tie: 'draw' },
  { beat0: 5, beat1: 2, need0: 1, need1: 2, tie: 'draw' },
  { beat0: 5, beat1: 2, need0: 2, need1: 2, tie: 'draw' },
  { beat0: 4, beat1: 2, need0: 1, need1: 1, tie: 'draw' },
  { beat0: 4, beat1: 2, need0: 2, need1: 1, tie: 'draw' },
  { beat0: 6, beat1: 3, need0: 1, need1: 1, tie: 'draw' },
  { beat0: 6, beat1: 3, need0: 2, need1: 1, tie: 'draw' },
  { beat0: 3, beat1: 2, need0: 1, need1: 2, tie: 'draw' },
  { beat0: 5, beat1: 3, need0: 2, need1: 2, tie: 'draw' },
];

function rng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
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
function craftedFamily(): Grid[] {
  const out: Grid[] = [];
  const combos = [
    [[0, 0, BLOCK], [2, 2, BLINKER], [4, 4, BLOCK]],
    [[1, 1, GLIDER], [4, 3, BLINKER], [2, 5, BEEHIVE]],
    [[2, 2, BLOCK], [3, 3, BLINKER], [4, 4, GLIDER]],
    [[1, 2, BLINKER], [3, 2, BEEHIVE], [4, 4, BLOCK], [2, 4, GLIDER]],
    [[2, 1, GLIDER], [1, 4, BLOCK], [4, 2, BLINKER], [5, 5, BEEHIVE]],
    [[3, 1, BLINKER], [2, 3, BLOCK], [4, 4, BLINKER], [1, 5, GLIDER]],
    [[2, 2, GLIDER], [2, 3, BLOCK], [4, 3, BLINKER], [3, 4, BEEHIVE]],
    [[1, 1, BLOCK], [3, 2, GLIDER], [4, 4, BLOCK], [2, 5, BLINKER]],
  ] as Array<Array<[number, number, number[][]]>>;
  for (const combo of combos) {
    const g = Array<number>(64).fill(0);
    for (const [x, y, p] of combo) stamp(g, x, y, p);
    out.push(g);
  }
  out.push([...TUNED_SEED_8]);
  return out;
}

interface Profile { score: number; text: string; seed: Grid; variant: Variant }

function profile(seed: Grid, variant: Variant): Profile | null {
  const config = makeConfig(seed, variant);
  const root = { grid: [...seed], used: [0, 0] as [number, number], turn: 0 as PlayerId };
  const analysis = analyzeDuel(root, config, 200_000);
  if (analysis.status !== 'complete') return null;
  const cls = analysis.candidates.map(c => c.classification);
  const n = (l: string) => cls.filter(c => c === l).length;
  const g = n('guaranteed'), c = n('cooperative'), f = n('refuted'), r = n('routes');

  const base = simulateDuel(seed, config);
  let coupling = 0;
  const examples: string[] = [];
  for (const action of listLegalActions(config)) {
    const snap = simulateDuel(toggleCell(seed, action.index), config);
    const d0 = snap.checks[0].count - base.checks[0].count;
    const d1 = snap.checks[1].count - base.checks[1].count;
    if (d0 !== 0 && d1 !== 0) {
      coupling++;
      if (examples.length < 2) examples.push(`(${action.x},${action.y}) 远${base.checks[0].count}->${snap.checks[0].count} 近${base.checks[1].count}->${snap.checks[1].count}`);
    }
  }
  const allLabels = g > 0 && c > 0 && f > 0;
  let score = 0;
  // 首选三态齐备且分布克制的局面
  if (allLabels) score += 1000;
  score += Math.min(g, 3) * 30 + Math.min(c, 3) * 40 + Math.min(f, 4) * 8 + Math.min(coupling, 5) * 10;
  score -= Math.max(0, g - 3) * 20;
  const text = [
    `variant beat=${variant.beat0}/${variant.beat1} need=${variant.need0}/${variant.need1} tie=${variant.tie}`,
    `G=${g} C=${c} R=${r} F=${f} coupling=${coupling} allLabels=${allLabels} nodes=${analysis.nodesExplored}`,
    ...examples,
    ...analysis.candidates.map(cand => {
      const a = cand.move.action;
      return `  (${a.x},${a.y}) ${cand.classification.padEnd(11)} forced=${cand.forcedReplies}/${cand.replyCount} possible=${cand.possibleReplies}/${cand.replyCount} win=${cand.verdict.winner} leaves=${cand.verdict.leaves}`;
    }),
  ].join('\n');
  return { score, text, seed, variant };
}

const seeds: Grid[] = [...craftedFamily()];
for (let i = 0; i < 300; i++) seeds.push(randomSeed(0.1 + (i % 8) * 0.028, 2000 + i));

const ranked: Profile[] = [];
for (const seed of seeds) {
  for (const variant of VARIANTS) {
    const p = profile(seed, variant);
    if (p) ranked.push(p);
  }
}
ranked.sort((a, b) => b.score - a.score);
const threeWay = ranked.filter(p => p.text.includes('allLabels=true'));
console.log(`共评估 ${ranked.length} 个种子×参数组合，三态齐备组合 ${threeWay.length} 个`);
for (const p of (threeWay.length ? threeWay.slice(0, 4) : ranked.slice(0, 4))) {
  console.log('=== score', p.score, '===');
  console.log(p.text);
  console.log('SEED:', JSON.stringify(p.seed));
  console.log('VARIANT:', JSON.stringify(p.variant));
  console.log();
}
