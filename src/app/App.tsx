import { useState } from 'react';
import { FreePlayApp } from './FreePlay';
import { DuelApp } from '../features/duel/ui/DuelApp';
import './shell.css';

export function App() {
  const [mode, setMode] = useState<'free' | 'duel'>('free');
  return <div className="app-shell">
    <nav className="mode-bar" role="tablist" aria-label="工作模式切换">
      <div className="mode-brand" aria-hidden="true">
        <span className="brand-mark small"><span/><span/><span/><span/></span>
        <span>CELLULAR BAND</span>
      </div>
      <div className="mode-tabs" role="tablist">
        <button role="tab" aria-selected={mode === 'free'} className={mode === 'free' ? 'active' : ''}
          onClick={() => setMode('free')}>自由演奏</button>
        <button role="tab" aria-selected={mode === 'duel'} className={mode === 'duel' ? 'active duel' : ''}
          onClick={() => setMode('duel')}>对抗式细胞二重奏</button>
      </div>
      <span className="mode-hint">同一套网格引擎 · 两种玩法</span>
    </nav>
    <div className={`mode-pane ${mode === 'free' ? '' : 'is-hidden'}`}><FreePlayApp /></div>
    <div className={`mode-pane ${mode === 'duel' ? '' : 'is-hidden'}`}><DuelApp /></div>
  </div>;
}
