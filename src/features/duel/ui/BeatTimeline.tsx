import type { DuelConfig, DuelSnapshot } from '../model/duelTypes';

interface MiniGridProps { grid: number[]; size: number; active: boolean; beat: boolean }
function MiniGrid({ grid, size, active, beat }: MiniGridProps) {
  return <div className={`mini-grid ${active ? 'active' : ''} ${beat ? 'is-beat' : ''}`}
    style={{ gridTemplateColumns: `repeat(${size}, 1fr)` }} aria-hidden="true">
    {grid.map((value, index) => <span key={index} className={value ? 'cell-on' : 'cell-off'} />)}
  </div>;
}

interface Props {
  config: DuelConfig;
  snapshot: DuelSnapshot;
  playingStep: number | null;
  auditionPlaying: boolean;
  highlightBeat: number | null;
  onHighlightBeat: (beat: number | null) => void;
  onPlayBeat: (beat: number) => void;
  onPlayAll: () => void;
  onStop: () => void;
}

const PLAYER_NAMES = ['玩家一 · 先手', '玩家二 · 后手'];

export function BeatTimeline({ config, snapshot, playingStep, auditionPlaying, highlightBeat,
  onHighlightBeat, onPlayBeat, onPlayAll, onStop }: Props) {
  const beats = [...new Set(config.targets.map(target => target.beat))].sort((a, b) => a - b);
  return <section className="beat-timeline" aria-label="拍点判分与试听">
    <div className="beat-head">
      <div><span className="eyebrow">BEAT JUDGEMENT</span><h3>指定拍点 · 真实事件判分</h3></div>
      <div className="beat-audio-actions">
        <button className="small-button" onClick={onPlayAll} disabled={auditionPlaying}>▶ 自动演化试听</button>
        <button className="small-button" onClick={onStop} disabled={!auditionPlaying && playingStep === null}>■ 停止</button>
      </div>
    </div>
    <p className="hint">判分直接读取演化产生的出生/消亡事件；声部静音或节奏门关闭只影响试听声音，不改变任何判定。</p>

    <div className="check-cards">
      {snapshot.checks.map((check, player) => {
        const target = check.target;
        const active = highlightBeat === target.beat;
        return <div key={player} className={`check-card player-${player} ${check.met ? 'met' : 'miss'} ${active ? 'highlight' : ''}`}>
          <div className="check-card-top">
            <span className={`player-dot p${player}`} />
            <strong>{PLAYER_NAMES[player]}</strong>
            <span className={`met-badge ${check.met ? 'yes' : 'no'}`}>{check.met ? '音型达成' : '未达成'}</span>
          </div>
          <div className="check-spec">第 <b>{target.beat}</b> 拍 · {target.kind === 'birth' ? '出生' : '消亡'}事件 · 区域 {target.zone.x0},{target.zone.y0}–{target.zone.x1},{target.zone.y1}
            <button className="link-button" onClick={() => onHighlightBeat(active ? null : target.beat)}>{active ? '取消高亮' : '棋盘高亮'}</button>
          </div>
          <div className="check-count">
            <span className="count-value">{check.count}<small> / 需 {check.need}</small></span>
            <span className="count-bar"><i style={{ width: `${Math.min(100, check.count / check.need * 100)}%` }} /></span>
            <button className="small-button" onClick={() => onPlayBeat(target.beat)}>♫ 试听本拍</button>
          </div>
          <div className="hit-chips">
            {check.hitIndices.length === 0 ? <span className="hint">该拍区域内没有符合类型的事件</span>
              : check.hitIndices.slice(0, 12).map(index => {
                const x = index % config.size;
                const y = Math.floor(index / config.size);
                return <span key={index} className={`hit-chip ${target.kind}`}>{target.kind === 'birth' ? '生' : '亡'}({x},{y})</span>;
              })}
            {check.hitIndices.length > 12 && <span className="hint">等 {check.hitIndices.length} 个</span>}
          </div>
        </div>;
      })}
    </div>

    <div className="evolution-strip" aria-label="逐代演化缩略图">
      {snapshot.grids.map((grid, step) => {
        const isBeat = beats.includes(step);
        return <div key={step} className={`strip-item ${playingStep === step ? 'playing' : ''}`}>
          <MiniGrid grid={grid} size={config.size} active={playingStep === step} beat={isBeat} />
          <span className="strip-label">G{step}{isBeat ? ` · 拍${step}` : ''}</span>
        </div>;
      })}
    </div>
    <div className="settlement-line" role="status">{snapshot.reason}</div>
  </section>;
}
