import { useState } from 'react';
import { CountSelector } from '../../rules/ui/CountSelector';
import { toggleCount } from '../../rules/lib/rule';
import { rulePresets } from '../../rules/model/presets';
import {
  SCENARIO_PRESETS,
  ZONE_PRESET_LABELS,
  centerRect,
  clampRect,
  defaultDuelDraft,
} from '../model/duelScenarios';
import type { DuelDraft, TargetDraft, ZonePresetId } from '../model/duelScenarios';
import type { DuelEventKind, TieRule } from '../model/duelTypes';

interface Props { onStart: (draft: DuelDraft) => void }

const SEED_LABELS: Record<DuelDraft['seedKind'], string> = {
  tuned: '校准种子（默认）',
  micro: '单线微局种子',
  coupling: '强耦合种子',
  structures: '结构簇',
  gliders: '滑翔机',
  random: '固定随机',
  empty: '空白棋盘',
};

const TIE_OPTIONS: Array<{ value: TieRule; title: string; desc: string }> = [
  { value: 'draw', title: '判和', desc: '同时达标或均未达标，一律和局' },
  { value: 'firstWins', title: '先手优先', desc: '双方同时达标时判玩家一（先手）胜' },
  { value: 'secondWins', title: '后手优先', desc: '双方同时达标时判玩家二（后手）胜' },
];

function RectInputs({ rect, size, onChange, label }: { rect: DuelDraft['actionArea']; size: number; onChange: (rect: DuelDraft['actionArea']) => void; label: string }) {
  const fields: Array<['x0' | 'y0' | 'x1' | 'y1', string]> = [['x0', 'X起'], ['y0', 'Y起'], ['x1', 'X止'], ['y1', 'Y止']];
  return <div className="rect-inputs">
    <span className="rect-label">{label}</span>
    {fields.map(([key, text]) => <label key={key}>{text}
      <input type="number" min={0} max={size - 1} value={rect[key]} aria-label={`${label}${text}`}
        onChange={event => onChange(clampRect({ ...rect, [key]: Number(event.target.value) }, size))} />
    </label>)}
  </div>;
}

function TargetEditor({ title, tone, target, size, onChange }: {
  title: string; tone: 'p0' | 'p1'; target: TargetDraft; size: number; onChange: (next: TargetDraft) => void;
}) {
  return <div className={`target-editor ${tone}`}>
    <div className="target-title"><span className={`player-dot ${tone}`} /><strong>{title}</strong></div>
    <div className="target-grid">
      <label>指定拍点（第 N 次演化）
        <input type="number" min={1} max={12} value={target.beat}
          onChange={event => onChange({ ...target, beat: Math.max(1, Math.min(12, Number(event.target.value) || 1)) })} />
      </label>
      <label>音型事件
        <select value={target.kind} onChange={event => onChange({ ...target, kind: event.target.value as DuelEventKind })}>
          <option value="birth">出生（birth）</option>
          <option value="death">消亡（death）</option>
        </select>
      </label>
      <label>目标区域
        <select value={target.zonePreset} onChange={event => onChange({ ...target, zonePreset: event.target.value as ZonePresetId })}>
          {Object.entries(ZONE_PRESET_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>最少事件数
        <input type="number" min={1} max={9} value={target.need}
          onChange={event => onChange({ ...target, need: Math.max(1, Math.min(9, Number(event.target.value) || 1)) })} />
      </label>
    </div>
    {target.zonePreset === 'custom' && <RectInputs rect={target.customZone} size={size} label="自定义目标区"
      onChange={customZone => onChange({ ...target, customZone })} />}
    <p className="hint">判定：第 {target.beat} 拍在所选区域内至少出现 {target.need} 个{target.kind === 'birth' ? '出生' : '消亡'}事件。</p>
  </div>;
}

export function DuelSetup({ onStart }: Props) {
  const [draft, setDraft] = useState<DuelDraft>(() => defaultDuelDraft());
  const patch = (partial: Partial<DuelDraft>) => setDraft(previous => ({ ...previous, ...partial }));
  const patchTarget = (index: 0 | 1, next: TargetDraft) =>
    setDraft(previous => {
      const targets: [TargetDraft, TargetDraft] = [previous.targets[0], previous.targets[1]];
      targets[index] = next;
      return { ...previous, targets };
    });

  return <section className="panel duel-setup" aria-label="对抗二重奏开局设置">
    <div className="setup-intro">
      <span className="eyebrow">LOCKED SETUP</span>
      <h2>开局锁定：预算、目标与和局规则</h2>
      <p className="hint">两位玩家共用同一棋盘，轮流在橙色虚线限定区域内增删一个细胞（各消耗 1 次动作预算）。全部参数在锁定后不可更改；应对树会枚举所有合法对方应手。</p>
    </div>

    <div className="scenario-grid">
      {SCENARIO_PRESETS.map(preset => <button key={preset.id}
        className={`scenario-card ${draft.scenarioId === preset.id ? 'active' : ''}`}
        onClick={() => setDraft(preset.build())}>
        <strong>{preset.name}</strong>
        <span>{preset.summary}</span>
        <em>{draft.scenarioId === preset.id ? '✓ 已选用' : '选用此剧本'}</em>
      </button>)}
    </div>

    <div className="setup-columns">
      <div className="setup-block">
        <h3>棋盘与规则</h3>
        <label className="form-row">对局名称<input value={draft.name} maxLength={40} onChange={e => patch({ name: e.target.value })} /></label>
        <label className="form-row">棋盘尺寸
          <select value={draft.size} onChange={e => {
            const size = Number(e.target.value);
            patch({ size, actionArea: clampRect(draft.actionArea, size),
              targets: [
                { ...draft.targets[0], customZone: clampRect(draft.targets[0].customZone, size) },
                { ...draft.targets[1], customZone: clampRect(draft.targets[1].customZone, size) },
              ] });
          }}>
            <option value={8}>8 × 8（搜索最快）</option>
            <option value={10}>10 × 10</option>
            <option value={12}>12 × 12（分支更大）</option>
          </select>
        </label>
        <div className="preset-row">
          {rulePresets.map(preset => <button key={preset.name}
            className={JSON.stringify(preset.rule) === JSON.stringify(draft.rule) ? 'active' : ''}
            onClick={() => patch({ rule: { ...preset.rule } })}>{preset.name}</button>)}
        </div>
        <CountSelector label="出生 · 相邻存活数" values={draft.rule.birth} disabled={false}
          onToggle={count => patch({ rule: toggleCount(draft.rule, 'birth', count) })} />
        <CountSelector label="存活 · 相邻存活数" values={draft.rule.survive} disabled={false}
          onToggle={count => patch({ rule: toggleCount(draft.rule, 'survive', count) })} />
        <label className="form-row">边界
          <select value={draft.rule.boundary} onChange={e => patch({ rule: { ...draft.rule, boundary: e.target.value as 'wrap' | 'wall' } })}>
            <option value="wrap">环绕相接</option>
            <option value="wall">边缘外全为空</option>
          </select>
        </label>
        <label className="form-row">初始棋盘
          <select value={draft.seedKind} onChange={e => patch({ seedKind: e.target.value as DuelDraft['seedKind'] })}>
            {Object.entries(SEED_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {draft.seedKind === 'random' && <label className="form-row">随机种子
          <input type="number" value={draft.randomSeed} onChange={e => patch({ randomSeed: Number(e.target.value) })} />
        </label>}
      </div>

      <div className="setup-block">
        <h3>限定动作区域与预算</h3>
        <div className="area-quick-row">
          {([['3×3', 3], ['4×4', 4], ['5×5', 5], ['全棋盘', draft.size]] as Array<[string, number]>).map(([label, width]) =>
            <button key={label} onClick={() => patch({ actionArea: centerRect(draft.size, width) })}>{label}</button>)}
        </div>
        <RectInputs rect={draft.actionArea} size={draft.size} label="动作区" onChange={actionArea => patch({ actionArea })} />
        <div className="budget-row">
          <label className="budget p0">玩家一预算<input type="number" min={1} max={6} value={draft.budgets[0]}
            onChange={e => patch({ budgets: [Math.max(1, Math.min(6, Number(e.target.value) || 1)), draft.budgets[1]] })} /><span>次增删</span></label>
          <label className="budget p1">玩家二预算<input type="number" min={1} max={6} value={draft.budgets[1]}
            onChange={e => patch({ budgets: [draft.budgets[0], Math.max(1, Math.min(6, Number(e.target.value) || 1))] })} /><span>次增删</span></label>
        </div>

        <h3>锁定音型目标</h3>
        <TargetEditor title="玩家一（先手 · 青色）" tone="p0" target={draft.targets[0]} size={draft.size}
          onChange={next => patchTarget(0, next)} />
        <TargetEditor title="玩家二（后手 · 珊瑚色）" tone="p1" target={draft.targets[1]} size={draft.size}
          onChange={next => patchTarget(1, next)} />

        <h3>同时达标时的和局规则</h3>
        <div className="tie-options" role="radiogroup" aria-label="和局规则">
          {TIE_OPTIONS.map(option => <label key={option.value} className={`tie-option ${draft.tieRule === option.value ? 'active' : ''}`}>
            <input type="radio" name="tieRule" checked={draft.tieRule === option.value}
              onChange={() => patch({ tieRule: option.value })} />
            <span><strong>{option.title}</strong><small>{option.desc}</small></span>
          </label>)}
        </div>
      </div>
    </div>

    <div className="setup-footer">
      <p className="hint">开局后配置即锁定；对局会自动保存双方每一手输入、预算变化与目标结算，可随时导出或重新打开并重算。</p>
      <button className="lock-button" data-testid="duel-lock-start" onClick={() => onStart(draft)}>🔒 锁定配置 · 开局对局</button>
    </div>
  </section>;
}
