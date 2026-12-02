/* 对抗二重奏核心正确性验证。
   运行：npx tsx scripts/verify-duel.ts
   覆盖：全合法应手枚举、三态判定、独立参考求解器交叉校验、跨拍耦合、
   静音不影响判分、和局规则真值表、对局存档往返与重算、篡改检测、性能。 */
import assert from 'node:assert/strict';
import { analyzeDuel, classifyCandidate } from '../src/features/duel/lib/duelTree';
import type { NodeVerdict } from '../src/features/duel/lib/duelTree';
import {
  commitDuelMove,
  createDuelRecord,
  parseDuelRecord,
  reopenDuelRecord,
} from '../src/features/duel/lib/duelRecord';
import {
  createDuelConfig,
  defaultDuelDraft,
  SCENARIO_PRESETS,
} from '../src/features/duel/model/duelScenarios';
import {
  listLegalActions,
  settleOutcome,
  simulateDuel,
  stateAtPrefix,
  toggleCell,
} from '../src/features/duel/lib/duelEngine';
import { mapEvents } from '../src/features/mapping/lib/mapEvents';
import { defaultVoices } from '../src/features/mapping/model/voices';
import { defaultRule } from '../src/features/rules/model/presets';
import type { DuelConfig, Grid, PlayerId, RootState } from '../src/features/duel/model/duelTypes';

let passed = 0;
function check(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (error) { console.error(`  ✗ ${name}`); throw error; }
}

/* ---------- 独立参考求解器：朴素全枚举 + 独立极小极大 ---------- */
interface RefNode {
  winner: PlayerId | null;
  utility: number;
  leaves: number;
  p0Win: number; p1Win: number; draw: number;
  children: RefNode[];
}
function referenceSolve(root: RootState, config: DuelConfig): RefNode {
  const actions = listLegalActions(config);
  function rec(state: RootState): RefNode {
    const terminal = state.used[state.turn] >= config.budgets[state.turn];
    if (terminal) {
      const snap = simulateDuel(state.grid, config);
      return {
        winner: snap.winner,
        utility: snap.winner === 0 ? 1 : snap.winner === 1 ? -1 : 0,
        leaves: 1,
        p0Win: snap.winner === 0 ? 1 : 0,
        p1Win: snap.winner === 1 ? 1 : 0,
        draw: snap.winner === null ? 1 : 0,
        children: [],
      };
    }
    const children: RefNode[] = actions.map(action => {
      const grid = toggleCell(state.grid, action.index);
      const used: [number, number] = [state.used[0], state.used[1]];
      used[state.turn] += 1;
      return rec({ grid, used, turn: (1 - state.turn) as PlayerId });
    });
    const utilities = children.map(c => c.utility);
    const value = state.turn === 0 ? Math.max(...utilities) : Math.min(...utilities);
    const winner: PlayerId | null = value === 1 ? 0 : value === -1 ? 1 : null;
    return {
      winner, utility: value,
      leaves: children.reduce((s, c) => s + c.leaves, 0),
      p0Win: children.reduce((s, c) => s + c.p0Win, 0),
      p1Win: children.reduce((s, c) => s + c.p1Win, 0),
      draw: children.reduce((s, c) => s + c.draw, 0),
      children,
    };
  }
  return rec(root);
}

function rng(seed: number) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}
function randomConfig(seed: number): DuelConfig {
  const r = rng(seed);
  const size = 8;
  const area = { x0: 3, y0: 3, x1: 4, y1: 4 }; // 4 个合法应手
  const seedGrid: Grid = Array.from({ length: 64 }, () => (r() < 0.25 ? 1 : 0));
  const b0 = 1 + Math.floor(r() * 2);
  const b1 = 1 + Math.floor(r() * 2);
  const beatA = 1 + Math.floor(r() * 4);
  const beatB = 1 + Math.floor(r() * 4);
  return {
    version: 1, id: 'rand', name: 'rand', size, rule: structuredClone(defaultRule), seed: seedGrid,
    actionArea: area, budgets: [b0, b1],
    targets: [
      { beat: beatA, zone: { x0: 2, y0: 2, x1: 5, y1: 5 }, kind: r() < 0.5 ? 'birth' : 'death', need: 1 },
      { beat: beatB, zone: { x0: 3, y0: 3, x1: 6, y1: 6 }, kind: r() < 0.5 ? 'birth' : 'death', need: 1 },
    ],
    tieRule: (['draw', 'firstWins', 'secondWins'] as const)[Math.floor(r() * 3)],
    scenarioId: 'rand', createdAt: new Date(0).toISOString(),
  };
}

console.log('1) 微局示范：全合法应手与三态判定');
const microDraft = SCENARIO_PRESETS.find(p => p.id === 'coop-micro')!.build();
const microConfig = createDuelConfig(microDraft);
check('微局配置锁定 2×2 区域与各 1 预算', () => {
  assert.equal(microConfig.actionArea.x0, 3);
  assert.equal(listLegalActions(microConfig).length, 4);
  assert.deepEqual(microConfig.budgets, [1, 1]);
});
const microRoot: RootState = { grid: [...microConfig.seed], used: [0, 0], turn: 0 };
const microAnalysis = analyzeDuel(microRoot, microConfig, 200_000);
check('微局搜索完整且节点/叶数精确（21 节点 / 16 终局叶）', () => {
  assert.equal(microAnalysis.status, 'complete');
  assert.equal(microAnalysis.nodesExplored, 21);
  assert.equal(microAnalysis.root.leaves, 16);
  assert.equal(microAnalysis.candidates.length, 4);
  for (const candidate of microAnalysis.candidates) {
    assert.equal(candidate.replyCount, 4);
    assert.equal(candidate.exploredReplies, 4);
    assert.ok(candidate.complete);
  }
});
const microClasses = microAnalysis.candidates.map(c => c.classification);
console.log('   微局根候选判定：', microClasses.join(', '));
check('微局根候选呈现 cooperative / refuted / routes 三种真实结论', () => {
  assert.deepEqual(microClasses, ['cooperative', 'cooperative', 'refuted', 'routes']);
});
check('唯一合作路线 (3,3)→(4,4) 可被逐手核验', () => {
  const first = microAnalysis.candidates[0]; // (3,3)
  assert.equal(first.move.action.x, 3);
  assert.equal(first.move.action.y, 3);
  assert.equal(first.possibleReplies, 1);
  const winningReply = first.verdict.children[3]; // 序号 3 = (4,4)
  assert.equal(winningReply.move?.action.x, 4);
  assert.equal(winningReply.move?.action.y, 4);
  assert.equal(winningReply.winner, 0);
  // 其余三个应手都不能让 P0 取胜
  for (const reply of first.verdict.children.slice(0, 3)) assert.notEqual(reply.winner, 0);
});
check('微局四个开局落子都产生跨拍耦合（同时改变两个拍点计数）', () => {
  const base = simulateDuel(microConfig.seed, microConfig);
  let coupled = 0;
  for (const action of listLegalActions(microConfig)) {
    const snap = simulateDuel(toggleCell(microConfig.seed, action.index), microConfig);
    if (snap.checks[0].count !== base.checks[0].count && snap.checks[1].count !== base.checks[1].count) coupled++;
  }
  assert.equal(coupled, 4);
});

console.log('2) 默认远近交错：完整树、保证达成与跨拍影响');
const defaultConfig = createDuelConfig(defaultDuelDraft());
const defaultAnalysis = analyzeDuel({ grid: [...defaultConfig.seed], used: [0, 0], turn: 0 }, defaultConfig, 120_000);
check('默认对局在标准预算内穷尽（7381 节点）', () => {
  assert.equal(defaultAnalysis.status, 'complete');
  assert.equal(defaultAnalysis.nodesExplored, 7381);
  assert.equal(defaultAnalysis.root.leaves, 6561);
});
const defaultClasses = defaultAnalysis.candidates.map(c => c.classification);
console.log('   默认根候选判定：', defaultClasses.join(', '));
check('默认局面至少存在一个保证达成应手（校准种子）', () => {
  assert.ok(defaultClasses.includes('guaranteed'), `实际：${defaultClasses.join(',')}`);
  const guaranteed = defaultAnalysis.candidates.find(c => c.classification === 'guaranteed')!;
  assert.equal(guaranteed.forcedReplies, 9);
  assert.equal(guaranteed.verdict.winner, 0);
});
check('默认树每个叶路都在两个指定拍点完成判分', () => {
  const snap = simulateDuel(defaultConfig.seed, defaultConfig);
  assert.equal(snap.maxBeat, 5);
  assert.equal(snap.checks[0].target.beat, 5);
  assert.equal(snap.checks[1].target.beat, 2);
  assert.equal(snap.stepEvents.length, 5);
});
check('默认种子存在单格同时影响远拍与近拍的跨拍效果', () => {
  const base = simulateDuel(defaultConfig.seed, defaultConfig);
  let coupled = 0;
  for (const action of listLegalActions(defaultConfig)) {
    const snap = simulateDuel(toggleCell(defaultConfig.seed, action.index), defaultConfig);
    if (snap.checks[0].count !== base.checks[0].count && snap.checks[1].count !== base.checks[1].count) coupled++;
  }
  assert.ok(coupled >= 4, `耦合落子数=${coupled}`);
});
check('分析结果确定性：重复搜索结论一致', () => {
  const again = analyzeDuel({ grid: [...defaultConfig.seed], used: [0, 0], turn: 0 }, defaultConfig, 120_000);
  assert.deepEqual(again.candidates.map(c => [c.classification, c.verdict.winner, c.verdict.leaves]),
    defaultAnalysis.candidates.map(c => [c.classification, c.verdict.winner, c.verdict.leaves]));
});

console.log('3) 搜索预算截断 → 搜索尚未完成，且绝不报保证');
check('极小节点预算下结论为 incomplete', () => {
  const truncated = analyzeDuel(microRoot, microConfig, 5);
  assert.equal(truncated.status, 'truncated');
  assert.ok(truncated.candidates.length >= 1);
  for (const candidate of truncated.candidates) {
    if (!candidate.complete) assert.equal(candidate.classification, 'incomplete');
    assert.notEqual(candidate.classification, 'guaranteed');
  }
});
check('预算为 1 时根节点即截断，候选为空但状态诚实', () => {
  const truncated = analyzeDuel(microRoot, microConfig, 1);
  assert.equal(truncated.status, 'truncated');
  assert.equal(truncated.root.complete, false);
});

console.log('4) 与独立参考求解器交叉校验（20 个随机小对局）');
for (let i = 0; i < 20; i++) {
  const config = randomConfig(100 + i);
  const root: RootState = { grid: [...config.seed], used: [0, 0], turn: 0 };
  const mine = analyzeDuel(root, config, 200_000);
  const ref = referenceSolve(root, config);
  check(`随机对局 #${i + 1} 极小极大与叶计数一致`, () => {
    assert.equal(mine.root.leaves, ref.leaves);
    assert.equal(mine.root.winner, ref.winner);
    assert.equal(mine.root.p0WinLeaves, ref.p0Win);
    assert.equal(mine.root.p1WinLeaves, ref.p1Win);
    assert.equal(mine.root.drawLeaves, ref.draw);
    mine.candidates.forEach((candidate, index) => {
      const refChild = ref.children[index];
      assert.equal(candidate.verdict.winner, refChild.winner);
      assert.equal(candidate.verdict.leaves, refChild.leaves);
      const expectedClass = classifyCandidate(candidate.verdict, 0);
      assert.equal(candidate.classification, expectedClass);
      // 独立按“存在取胜叶路的对手应手数”复核合作分类
      if (candidate.complete && candidate.verdict.winner !== 0) {
        const possible = candidate.verdict.children.filter(d => d.p0WinLeaves > 0).length;
        const expected = possible === 1 ? 'cooperative' : possible === 0 ? 'refuted' : 'routes';
        assert.equal(candidate.classification, expected);
      }
    });
  });
}

console.log('5) 和局规则真值表');
check('双方同时达标：三种预选规则分别结算', () => {
  assert.equal(settleOutcome([true, true], 'draw').winner, null);
  assert.equal(settleOutcome([true, true], 'firstWins').winner, 0);
  assert.equal(settleOutcome([true, true], 'secondWins').winner, 1);
});
check('单方达标与均未达标不受和局规则影响', () => {
  assert.equal(settleOutcome([true, false], 'secondWins').winner, 0);
  assert.equal(settleOutcome([false, true], 'firstWins').winner, 1);
  assert.equal(settleOutcome([false, false], 'firstWins').winner, null);
});

console.log('6) 静音区域仍按真实事件判分');
check('全部声部静音时音频映射为空，但判分快照仍有真实事件计数', () => {
  const snapshot = simulateDuel(defaultConfig.seed, defaultConfig);
  const allEvents = snapshot.stepEvents.flat();
  assert.ok(allEvents.length > 0);
  const mutedVoices = defaultVoices.map(voice => ({ ...voice, muted: true }));
  const notes = mapEvents(allEvents, mutedVoices, defaultConfig.size);
  assert.equal(notes.length, 0);
  const audibleNotes = mapEvents(allEvents, defaultVoices, defaultConfig.size);
  assert.ok(audibleNotes.length > 0);
  // 判分不依赖 voices：同一配置两次快照的检查结果一致
  const again = simulateDuel(defaultConfig.seed, defaultConfig);
  assert.deepEqual(again.checks.map(c => c.count), snapshot.checks.map(c => c.count));
});

console.log('7) 对局录制：双方输入、预算变化、结算往返与重算');
check('微局真实线路 (3,3)→(4,4) 被录制并结算为玩家一胜', () => {
  const record = createDuelRecord(microConfig, '验证微局');
  let next = commitDuelMove(record, 27); // (x=3,y=3)
  assert.equal(next.moves.length, 1);
  assert.deepEqual(next.moves[0].budgetAfter, [1, 0]);
  assert.equal(next.status, 'playing');
  next = commitDuelMove(next, 36); // (x=4,y=4)
  assert.equal(next.moves.length, 2);
  assert.deepEqual(next.moves[1].budgetAfter, [1, 1]);
  assert.equal(next.status, 'finished');
  assert.equal(next.settlement?.winner, 0);
  assert.ok(next.settlement?.snapshot.checks.every(c => typeof c.count === 'number'));

  const text = JSON.stringify(next);
  const parsed = parseDuelRecord(text);
  const reopened = reopenDuelRecord(parsed);
  assert.equal(reopened.status, 'finished');
  assert.equal(reopened.settlement?.winner, 0);
  assert.deepEqual(reopened.moves.map(m => [m.player, m.index, m.budgetAfter]),
    next.moves.map(m => [m.player, m.index, m.budgetAfter]));

  // 重开后在第 0 手（开局）重算应对树，结论与首次分析一致
  const prefix0 = stateAtPrefix(reopened.config, reopened.moves, 0);
  const recomputed = analyzeDuel(prefix0, reopened.config, 200_000);
  assert.deepEqual(recomputed.candidates.map(c => c.classification), microClasses);

  // 在第 1 手后（玩家二决策点）重算：玩家二面对的 4 个应手全部可判定
  const prefix1 = stateAtPrefix(reopened.config, reopened.moves, 1);
  assert.equal(prefix1.turn, 1);
  const atP2 = analyzeDuel(prefix1, reopened.config, 200_000);
  assert.equal(atP2.status, 'complete');
  assert.equal(atP2.candidates.length, 4);
  const chosen = atP2.candidates.find(c => c.move.action.x === 4 && c.move.action.y === 4)!;
  assert.equal(chosen.classification, 'refuted'); // 该应手结算为 P0 胜，P2 视角被破解

  // 篡改预算记录必须被校验拒绝
  const tampered = JSON.parse(text) as typeof next;
  tampered.moves[0].budgetAfter = [0, 0];
  assert.throws(() => parseDuelRecord(JSON.stringify(tampered)), /预算变化/);
  // 篡改结算胜方必须被重算校验拒绝
  const tamperedSettle = JSON.parse(text) as typeof next;
  tamperedSettle.settlement.winner = 1;
  assert.throws(() => parseDuelRecord(JSON.stringify(tamperedSettle)), /结算结果与重算/);
});

check('进行中对局也可序列化重开且不丢输入', () => {
  const record = createDuelRecord(defaultConfig);
  const one = commitDuelMove(record, listLegalActions(defaultConfig)[0].index);
  const parsed = parseDuelRecord(JSON.stringify(one));
  const reopened = reopenDuelRecord(parsed);
  assert.equal(reopened.status, 'playing');
  assert.equal(reopened.moves.length, 1);
  assert.equal(reopened.moves[0].player, 0);
});

console.log('8) 性能基线');
{
  const t0 = Date.now();
  analyzeDuel({ grid: [...defaultConfig.seed], used: [0, 0], turn: 0 }, defaultConfig, 120_000);
  console.log(`   默认树分析耗时 ${Date.now() - t0} ms`);
  const longDraft = SCENARIO_PRESETS.find(p => p.id === 'longgame')!.build();
  const longConfig = createDuelConfig(longDraft);
  const t1 = Date.now();
  const long = analyzeDuel({ grid: [...longConfig.seed], used: [0, 0], turn: 0 }, longConfig, 900_000);
  console.log(`   远拍布局树：${long.nodesExplored} 节点，status=${long.status}，耗时 ${Date.now() - t1} ms`);
}

console.log(`\n全部 ${passed} 组检查通过。`);
