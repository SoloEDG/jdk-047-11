import { useEffect, useMemo, useState } from 'react';
import type { DuelConfig, DuelStatus, PlayerId } from '../model/duelTypes';
import { SEARCH_CAP_OPTIONS } from '../model/duelScenarios';
import {
  CLASS_HINT,
  CLASS_LABEL,
  focusWinLeafCount,
  pathKey,
  resolvePath,
} from '../lib/duelTree';
import type { AnalysisResult, NodeVerdict } from '../lib/duelTree';
import { isTerminal, listLegalActions } from '../lib/duelEngine';
import type { RootState } from '../model/duelTypes';

interface Props {
  config: DuelConfig;
  rootState: RootState;
  analysis: AnalysisResult | null;
  analyzing: boolean;
  cap: number;
  onCapChange: (cap: number) => void;
  cursorPath: number[];
  onCursorPath: (path: number[]) => void;
  onCommitMove: (index: number) => void;
  canCommit: boolean;
  status: DuelStatus;
}

const CLASS_TONE: Record<string, string> = {
  guaranteed: 'tone-guaranteed',
  cooperative: 'tone-cooperative',
  routes: 'tone-routes',
  refuted: 'tone-refuted',
  incomplete: 'tone-incomplete',
  unsearch: 'tone-unsearch',
};

function outcomeText(verdict: NodeVerdict, focus: PlayerId): string {
  const win = focusWinLeafCount(verdict, focus);
  if (verdict.complete) return `完整 ${verdict.leaves} 叶 · 我方取胜路线 ${win}`;
  return `已展开 ${verdict.nodesExplored} 节点 · 分支未穷尽`;
}

export function DuelTreePanel(props: Props) {
  const { config, rootState, analysis, analyzing, cap, onCapChange, cursorPath, onCursorPath, onCommitMove, canCommit, status } = props;
  const actions = useMemo(() => listLegalActions(config), [config]);
  const focus = rootState.turn;
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['']));

  useEffect(() => {
    setExpanded(previous => {
      const next = new Set(previous);
      next.add('');
      let acc: number[] = [];
      next.add(pathKey(acc));
      for (const ordinal of cursorPath) {
        acc = [...acc, ordinal];
        next.add(pathKey(acc));
      }
      return next;
    });
  }, [cursorPath]);

  const candidateByOrdinal = useMemo(() => {
    const map = new Map<number, AnalysisResult['candidates'][number]>();
    for (const candidate of analysis?.candidates ?? []) map.set(candidate.ordinal, candidate);
    return map;
  }, [analysis]);

  function toggleExpanded(key: string) {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  function renderBranch(path: number[], depth: number): React.ReactNode {
    const key = pathKey(path);
    const resolved = resolvePath(rootState, config, path);
    if (!resolved) return null;
    const { state, steps } = resolved;
    const verdict = analysis?.verdicts.get(key);
    const terminal = isTerminal(config, state.used, state.turn);
    const isOpen = expanded.has(key);
    const isCursor = pathKey(cursorPath) === key;
    const lastStep = steps[steps.length - 1];

    let label: React.ReactNode;
    if (path.length === 0) {
      label = <><strong>当前局面</strong><span className="branch-sub">轮到玩家{state.turn + 1} · 剩余预算 {config.budgets[state.turn] - state.used[state.turn]}</span></>;
    } else if (lastStep) {
      label = <><span className={`branch-player p${lastStep.player}`}>P{lastStep.player + 1}</span>
        <span className="branch-move">{lastStep.before === 1 ? '删' : '增'} ({lastStep.action.x},{lastStep.action.y})</span>
        <span className="branch-sub">格 {lastStep.action.index}</span></>;
    }

    return <div key={key} className={`tree-branch ${isCursor ? 'cursor' : ''}`} style={{ marginLeft: depth * 14 }}>
      <div className="tree-row" role="treeitem" aria-expanded={terminal ? undefined : isOpen}>
        {!terminal
          ? <button className="tree-chevron" aria-label={isOpen ? '收起分支' : '展开分支'} onClick={event => { event.stopPropagation(); toggleExpanded(key); }}>{isOpen ? '▾' : '▸'}</button>
          : <span className="tree-chevron leaf">•</span>}
        <button className="tree-row-main" onClick={() => onCursorPath(path)} aria-current={isCursor ? 'true' : undefined}>
          <span className="tree-label">{label}</span>
          <span className={`tree-verdict ${verdict ? (verdict.complete ? `winner-${verdict.winner ?? 'draw'}` : 'truncated') : 'unsearch'}`}>
            {analyzing && !verdict ? '搜索中…'
              : !verdict ? '未搜索'
              : !verdict.complete ? '截断'
              : terminal ? (verdict.winner === null ? '和局' : `P${verdict.winner + 1}胜`)
              : (verdict.winner === null ? '最优和' : `最优P${verdict.winner + 1}胜`)}
          </span>
        </button>
      </div>
      {isOpen && !terminal && <div role="group" className="tree-children">
        {actions.map((_, ordinal) => renderBranch([...path, ordinal], depth + 1))}
      </div>}
    </div>;
  }

  return <section className="panel tree-panel" aria-label="合法对方应手应对树">
    <div className="section-heading">
      <div><h2>应对树 · 所有合法应手</h2><p className="hint">每个格子的增/删都是一条真实应手；点击任意分支即在棋盘进入对应后继并可试听。</p></div>
    </div>

    <div className={`search-status ${analysis?.status === 'complete' ? 'complete' : 'truncated'}`} role="status"
      data-testid="duel-search-status" data-status={analyzing ? 'analyzing' : analysis?.status ?? 'idle'}>
      {analyzing ? '正在展开应对树并重算每个判断…'
        : analysis?.status === 'complete'
          ? `搜索完整：已覆盖全部合法延续（${analysis.nodesExplored.toLocaleString()} 节点），结论可作为策略依据。`
          : `搜索尚未完成：已展开 ${analysis?.nodesExplored.toLocaleString() ?? 0} / ${cap.toLocaleString()} 节点，未覆盖全部应手；以下保证性结论一律保留。`}
    </div>
    <div className="cap-row" aria-label="搜索预算">
      <span>搜索预算</span>
      {SEARCH_CAP_OPTIONS.map(option => <button key={option.cap} className={cap === option.cap ? 'active' : ''}
        title={option.hint} disabled={analyzing} onClick={() => onCapChange(option.cap)}>{option.label} · {(option.cap / 10000).toFixed(0)}万</button>)}
    </div>

    <div className="candidate-list">
      {actions.map((action, ordinal) => {
        const candidate = candidateByOrdinal.get(ordinal);
        const verdict = candidate?.verdict ?? analysis?.verdicts.get(String(ordinal));
        const classification = candidate?.classification ?? (analysis && !candidate ? 'incomplete' : undefined);
        const tone = classification ? CLASS_TONE[classification] : 'tone-unsearch';
        const isCursor = pathKey(cursorPath) === String(ordinal);
        const before = rootState.grid[action.index] === 1;
        const coopReply = classification === 'cooperative' && candidate
          ? candidate.verdict.children.find(reply => focusWinLeafCount(reply, focus) > 0)
          : undefined;
        const coopMove = coopReply?.move;
        return <div key={action.index} className={`candidate-card ${tone} ${isCursor ? 'cursor' : ''}`}
          data-testid="duel-candidate" data-coord={`${action.x},${action.y}`} data-class={classification ?? 'pending'}>
          <button className="candidate-main" onClick={() => onCursorPath([ordinal])}>
            <span className="candidate-move"><b>({action.x},{action.y})</b><em>{before ? '删细胞' : '增细胞'}</em></span>
            <span className={`class-badge ${tone}`}>{classification ? CLASS_LABEL[classification] : analyzing ? '分析中' : '未搜索'}</span>
            <span className="candidate-evidence">
              {candidate ? outcomeText(candidate.verdict, focus)
                : verdict ? outcomeText(verdict, focus)
                : '该应手尚未进入搜索范围'}
            </span>
          </button>
          <div className="candidate-actions">
            {classification === 'cooperative' && coopMove && <button className="link-button"
              onClick={() => onCursorPath([ordinal, coopMove.ordinal])}>
              唯一合作应手 → ({coopMove.action.x},{coopMove.action.y})
            </button>}
            {classification === 'guaranteed' && <span className="guarantee-note">全部 {candidate?.replyCount ?? actions.length} 个对方应手均有对策</span>}
            {canCommit && status === 'playing' && <button className="commit-button" onClick={() => onCommitMove(action.index)}>落子实战</button>}
          </div>
        </div>;
      })}
    </div>

    <details className="tree-legend">
      <summary>三种判断如何区分？</summary>
      {(['guaranteed', 'cooperative', 'routes', 'refuted', 'incomplete'] as const).map(key =>
        <p key={key}><span className={`class-badge ${CLASS_TONE[key]}`}>{CLASS_LABEL[key]}</span> {CLASS_HINT[key]}</p>)}
      <p className="hint">树中每条叶路都用同一套锁定目标与和局规则重算；单条高分演化只出现在叶路证据里，不会被当作必胜策略。</p>
    </details>

    <div className="tree-browser" role="tree" aria-label="逐手应对树浏览器">
      {renderBranch([], 0)}
    </div>
  </section>;
}
