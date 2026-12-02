import type { DuelRecord } from '../model/duelTypes';

interface Props {
  record: DuelRecord;
  prefix: number;
  onReview: (prefix: number) => void;
}

const PLAYER_NAMES = ['玩家一（先手）', '玩家二（后手）'];

export function DuelStatusCard({ record, prefix, onReview }: Props) {
  const config = record.config;
  const used: [number, number] = [0, 0];
  for (const move of record.moves) used[move.player]++;
  const currentPlayer = record.moves.length % 2;
  const finished = record.status === 'finished';

  return <section className="panel duel-status-card" aria-label="对局状态与输入记录">
    <div className="section-heading">
      <h2>对局状态</h2>
      <span className={`turn-pill ${finished ? 'finished' : `p${currentPlayer}`}`}>
        {finished ? '对局已结算' : `轮到 ${PLAYER_NAMES[currentPlayer]}`}
      </span>
    </div>

    <div className="budget-grid">
      {([0, 1] as const).map(player => {
        const remaining = config.budgets[player] - used[player];
        return <div key={player} className={`budget-card p${player} ${!finished && currentPlayer === player ? 'active-turn' : ''}`}>
          <div className="budget-title"><span className={`player-dot p${player}`} />{PLAYER_NAMES[player]}</div>
          <div className="budget-pips" aria-label={`${PLAYER_NAMES[player]}剩余动作预算 ${remaining}`}>
            {Array.from({ length: config.budgets[player] }, (_, i) => <i key={i} className={i < remaining ? 'left' : 'used'} />)}
          </div>
          <small>剩余 {remaining} / {config.budgets[player]} 次增删</small>
        </div>;
      })}
    </div>

    <div className="locked-chips">
      <span className="chip">规则 B{config.rule.birth.join('')}/S{config.rule.survive.join('')} · {config.rule.boundary === 'wrap' ? '环绕' : '边界'}</span>
      <span className="chip">动作区 ({config.actionArea.x0},{config.actionArea.y0})–({config.actionArea.x1},{config.actionArea.y1})</span>
      <span className="chip">拍点 {[...new Set(config.targets.map(t => t.beat))].sort((a, b) => a - b).join(' / ')}</span>
      <span className="chip">和局：{config.tieRule === 'draw' ? '判和' : config.tieRule === 'firstWins' ? '先手胜' : '后手胜'}</span>
    </div>

    {finished && record.settlement && <div className={`settlement-banner ${record.settlement.winner === null ? 'draw' : `p${record.settlement.winner}`}`}
      data-testid="duel-settlement" data-winner={record.settlement.winner === null ? 'draw' : record.settlement.winner} role="alert">
      <strong>{record.settlement.winner === null ? '和局结算' : `${PLAYER_NAMES[record.settlement.winner]} 获胜`}</strong>
      <p>{record.settlement.reason}</p>
    </div>}

    <div className="move-log">
      <div className="move-log-head"><span>双方输入记录（点击任一手可重算当时应对树）</span><span className="mono">{record.moves.length} 手</span></div>
      {record.moves.length === 0 ? <p className="hint">尚未落子：点击棋盘橙色虚线区域内的格子，或在应对树候选上选择“落子实战”。</p>
        : <ol>
          {record.moves.map((move, index) => <li key={move.ply} className={`move-row p${move.player} ${prefix === index ? 'reviewing' : ''} ${index === record.moves.length - 1 ? 'latest' : ''}`}>
            <button onClick={() => onReview(index)} aria-label={`回看第 ${index + 1} 手之前的应对树`}>
              <span className="move-ply">#{String(index + 1).padStart(2, '0')}</span>
              <span className={`player-tag p${move.player}`}>P{move.player + 1}</span>
              <span className="move-action">{move.before === 1 ? '删除' : '增加'} ({move.x},{move.y})</span>
              <span className="move-budget mono">预算 {move.budgetAfter[0]}/{move.budgetAfter[1]}</span>
              <span className="move-review">重算树 ↗</span>
            </button>
          </li>)}
        </ol>}
    </div>
  </section>;
}
