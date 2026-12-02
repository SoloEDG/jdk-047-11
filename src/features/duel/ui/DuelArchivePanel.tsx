import { useRef } from 'react';
import type { DuelRecord } from '../model/duelTypes';

interface Props {
  records: DuelRecord[];
  currentId?: string;
  status: string;
  onOpen: (record: DuelRecord) => void;
  onExport: (record: DuelRecord) => void;
  onDelete: (id: string) => void;
  onImport: (text: string) => void;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function DuelArchivePanel({ records, currentId, status, onOpen, onExport, onDelete, onImport }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return <section className="panel duel-archive" aria-label="对抗对局档案">
    <div className="section-heading">
      <div><h2>对局档案</h2><p className="hint">保存双方输入、预算变化与目标结算；重新打开会按锁定配置重算每个判断。本地保留最近 8 场。</p></div>
      <button onClick={() => input.current?.click()}>导入对局</button>
    </div>
    <div className="duel-record-list">
      {records.length === 0 ? <p className="empty-takes">还没有对抗对局，锁定配置后第一手会自动存档。</p>
        : records.map(record => {
          const finished = record.status === 'finished';
          const winner = record.settlement?.winner;
          const stateClass = finished ? (winner === 0 ? 'p0' : winner === 1 ? 'p1' : 'draw') : 'playing';
          const stateLabel = finished ? (winner === 0 ? 'P1胜' : winner === 1 ? 'P2胜' : '和') : '进行';
          return <div key={record.id} className={`duel-record-row ${record.id === currentId ? 'current' : ''}`}>
            <span className={`record-state ${stateClass}`}>{stateLabel}</span>
            <div className="duel-record-info">
              <strong>{record.name}</strong>
              <small>{formatDate(record.updated)} · {record.config.size}×{record.config.size} · {record.moves.length} 手 · 预算 {record.config.budgets[0]}/{record.config.budgets[1]} · {record.config.tieRule === 'draw' ? '和局' : record.config.tieRule === 'firstWins' ? '先手优先' : '后手优先'}</small>
            </div>
            <button className="primary-small" data-testid="duel-reopen" onClick={() => onOpen(record)}>打开重算</button>
            <button onClick={() => onExport(record)}>下载</button>
            <button aria-label={`删除对局 ${record.name}`} onClick={() => onDelete(record.id)}>×</button>
          </div>;
        })}
    </div>
    <div className="recording-footer">
      <span role="status">{status || '就绪'}</span>
    </div>
    <input ref={input} type="file" hidden accept=".json,application/json" onChange={async event => {
      const file = event.target.files?.[0];
      if (file) {
        if (file.size > 4_000_000) onImport('');
        else onImport(await file.text());
      }
      event.target.value = '';
    }} />
  </section>;
}
