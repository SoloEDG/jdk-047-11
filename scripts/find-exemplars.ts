/* 寻找两个示范局面的种子字面量：
   1) micro：8×8、中央 2×2 动作区、各 1 次预算（全树 21 节点），根候选中同时出现
      guaranteed / cooperative / refuted，且存在跨拍耦合。
   2) rich：8×8、中央 3×3、各 2 次预算（7381 节点），draw 规则下根候选标签丰富、耦合强。
   运行：npx tsx scripts/find-exemplars.ts */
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
function randomSeed(size: number, density: number, seed: number): Grid {
  const r = rng(seed);
  return Array.from({ length: size * size }, () => (r() < density ? 1 : 0));
}
function stamp(g: Grid, size: number, ox: number, oy: number, pts: number[][]) {
  for (const [dx, dy] of pts) {
    const x = ox + dx, y = oy + dy;
    if (x >= 0 && x < size && y >= 0 && y < size) g[y * size + x] = 1;
  }
}

function configFor(kind: 'micro' | 'rich', seed: Grid, params: { b0: number; b1: number; n0: number; n1: number; a0: number; a1: number }): DuelConfig {
  const size = 8;
  return {
    version: 1, id: 'ex', name: 'ex', size,
    rule: structuredClone(defaultRule), seed: [...seed],
    actionArea: kind === 'micro' ? { x0: 3, y0: 3, x1: 4, y1: 4 } : centerRect(8, 3),
    budgets: kind === 'micro' ? [1, 1] : [2, 2],
    targets: [
      { beat: params.a0, zone: kind === 'micro' ? { x0: 2, y0: 2, x1: 5, y1: 5 } : { x0: 1, y0: 1, x1: 5, y1: 5 }, kind: 'birth', need: params.n0 },
      { beat: params.a1, zone: kind === 'micro' ? { x0: 3, y0: 3, x1: 6, y1: 6 } : { x0: 3, y0: 3, x1: 6, y1: 6 }, kind: 'death', need: params.n1 },
    ],
    tieRule: 'draw', scenarioId: 'ex', createdAt: new Date(0).toISOString(),
  };
}

function couplingCount(config: DuelConfig, seed: Grid): number {
  const base = simulateDuel(seed, config);
  let n = 0;
  for (const action of listLegalActions(config)) {
    const snap = simulateDuel(toggleCell(seed, action.index), config);
    if (snap.checks[0].count !== base.checks[0].count && snap.checks[1].count !== base.checks[1].count) n++;
  }
  return n;
}

function inspect(kind: 'micro' | 'rich', seed: Grid, params: Parameters<typeof configFor>[2]) {
  const config = configFor(kind, seed, params);
  const analysis = analyzeDuel({ grid: [...seed], used: [0, 0], turn: 0 as PlayerId }, config, 200_000);
  if (analysis.status !== 'complete') return null;
  const classes = analysis.candidates.map(c => c.classification);
  return { config, analysis, classes, coupling: couplingCount(config, seed) };
}

function literal(g: Grid): string {
  const rows: string[] = [];
  for (let y = 0; y < 8; y++) rows.push('  ' + g.slice(y * 8, y * 8 + 8).join(', '));
  return '[\n' + rows.join(',\n') + ',\n]';
}

// ---------- micro 搜索：三态齐备 ----------
console.log('### MICRO search');
const microParams = [
  { b0: 5, b1: 2, n0: 1, n1: 1, a0: 5, a1: 2 },
  { b0: 4, b1: 2, n0: 1, n1: 1, a0: 4, a1: 2 },
  { b0: 3, b1: 2, n0: 1, n1: 1, a0: 3, a1: 2 },
  { b0: 5, b1: 3, n0: 1, n1: 1, a0: 5, a1: 3 },
  { b0: 2, b1: 2, n0: 1, n1: 1, a0: 2, a1: 2 },
  { b0: 4, b1: 3, n0: 2, n1: 1, a0: 4, a1: 3 },
];
let microBest: ReturnType<typeof inspect> & { seed: Grid; params: (typeof microParams)[number] } | null = null;
let microScore = -1;
for (let i = 0; i < 4000; i++) {
  const density = 0.08 + (i % 10) * 0.03;
  const seed = randomSeed(8, density, 7000 + i);
  // 偶尔加入结构化簇
  if (i % 7 === 0) stamp(seed, 8, 2 + (i % 3), 2 + (i % 2), [[0, 0], [1, 0], [0, 1], [1, 1]]);
  for (const params of microParams) {
    const r = inspect('micro', seed, params);
    if (!r) continue;
    const has = (l: string) => r.classes.includes(l);
    let score = 0;
    if (has('guaranteed')) score += 50;
    if (has('cooperative')) score += 80;
    if (has('refuted')) score += 30;
    score += Math.min(r.coupling, 4) * 10;
    // 偏好标签种类多
    score += new Set(r.classes).size * 15;
    if (score > microScore) { microScore = score; microBest = { ...r, seed, params }; }
  }
}
if (microBest) {
  const r = microBest;
  console.log('MICRO BEST score', microScore, 'params', JSON.stringify(r.params), 'coupling', r.coupling);
  r.analysis.candidates.forEach(c => {
    const a = c.move.action;
    console.log(`  (${a.x},${a.y}) ${c.classification} forced=${c.forcedReplies}/${c.replyCount} possible=${c.possibleReplies} winner=${c.verdict.winner} leaves=${c.verdict.leaves}`);
    c.verdict.children.forEach(d => {
      const m = d.move!;
      console.log(`      reply (${m.action.x},${m.action.y}) -> winner=${d.winner} p0win=${d.p0WinLeaves} p1win=${d.p1WinLeaves} draw=${d.drawLeaves} met0=${d.p0MetLeaves} met1=${d.p1MetLeaves}`);
    });
  });
  console.log('MICRO SEED =', literal(r.seed));
}

// ---------- rich 默认种子：在新语义下找标签丰富 + 强耦合 ----------
console.log('\n### RICH search');
const richParams = [
  { b0: 5, b1: 2, n0: 1, n1: 1, a0: 5, a1: 2 },
  { b0: 5, b1: 2, n0: 2, n1: 1, a0: 5, a1: 2 },
  { b0: 4, b1: 2, n0: 1, n1: 2, a0: 4, a1: 2 },
  { b0: 6, b1: 3, n0: 1, n1: 1, a0: 6, a1: 3 },
];
let richBest: ReturnType<typeof inspect> & { seed: Grid; params: (typeof richParams)[number] } | null = null;
let richScore = -1;
for (let i = 0; i < 600; i++) {
  const seed = randomSeed(8, 0.1 + (i % 8) * 0.025, 9000 + i);
  if (i % 5 === 0) {
    stamp(seed, 8, 2 + (i % 4), 2 + ((i >> 1) % 4), [[0, 0], [1, 0], [2, 0]]);
    stamp(seed, 8, 4 + (i % 3), 4 + (i % 2), [[1, 0], [2, 0], [0, 1], [3, 1], [1, 2], [2, 2]]);
  }
  for (const params of richParams) {
    const r = inspect('rich', seed, params);
    if (!r) continue;
    const counts = new Map<string, number>();
    for (const c of r.classes) counts.set(c, (counts.get(c) ?? 0) + 1);
    let score = r.coupling * 12 + new Set(r.classes).size * 20;
    score += (counts.get('guaranteed') ?? 0) * 6;
    score += (counts.get('cooperative') ?? 0) * 25;
    score += (counts.get('refuted') ?? 0) * 4;
    if (score > richScore) { richScore = score; richBest = { ...r, seed, params }; }
  }
}
if (richBest) {
  const r = richBest;
  console.log('RICH BEST score', richScore, 'params', JSON.stringify(r.params), 'coupling', r.coupling, 'classes', r.classes.join(','));
  r.analysis.candidates.forEach(c => {
    const a = c.move.action;
    console.log(`  (${a.x},${a.y}) ${c.classification} forced=${c.forcedReplies}/${c.replyCount} possible=${c.possibleReplies} winner=${c.verdict.winner} leaves=${c.verdict.leaves} p0win=${c.verdict.p0WinLeaves}`);
  });
  console.log('RICH SEED =', literal(r.seed));
}

writeFileSync(new URL('./exemplar-seeds.json', import.meta.url), JSON.stringify({
  micro: microBest ? { seed: microBest.seed, params: microBest.params, score: microScore } : null,
  rich: richBest ? { seed: richBest.seed, params: richBest.params, score: richScore } : null,
}, null, 2));
console.log('\nwrote scripts/exemplar-seeds.json');
