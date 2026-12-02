import { useEffect, useMemo, useRef, useState } from 'react';
import { createAudioEngine } from '../../mapping/lib/audioEngine';
import type { AudioEngine } from '../../mapping/lib/audioEngine';
import { mapEvents } from '../../mapping/lib/mapEvents';
import { defaultVoices } from '../../mapping/model/voices';
import type { DuelRecord, DuelSnapshot } from '../model/duelTypes';
import { createDuelConfig } from '../model/duelScenarios';
import type { DuelDraft } from '../model/duelScenarios';
import { stateAtPrefix, simulateDuel } from '../lib/duelEngine';
import { analyzeDuel, resolvePath } from '../lib/duelTree';
import type { AnalysisResult } from '../lib/duelTree';
import { commitDuelMove, createDuelRecord, reopenDuelRecord } from '../lib/duelRecord';
import { loadDuelRecords, removeDuelRecord, upsertDuelRecord, exportDuelRecord, importDuelText } from '../lib/duelStorage';
import { DuelCanvas } from './DuelCanvas';
import type { BoardMarker } from './DuelCanvas';
import { BeatTimeline } from './BeatTimeline';
import { DuelTreePanel } from './DuelTreePanel';
import { DuelSetup } from './DuelSetup';
import { DuelArchivePanel } from './DuelArchivePanel';
import { DuelStatusCard } from './DuelStatusCard';
import './duel.css';

export function DuelApp() {
  const [phase, setPhase] = useState<'setup' | 'play'>('setup');
  const [record, setRecord] = useState<DuelRecord | null>(null);
  const [records, setRecords] = useState<DuelRecord[]>(() => loadDuelRecords().records);
  const [archiveStatus, setArchiveStatus] = useState<string>(() => loadDuelRecords().error || '');
  const [cap, setCap] = useState(120_000);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [cursorPath, setCursorPath] = useState<number[]>([]);
  const [reviewPrefix, setReviewPrefix] = useState<number | null>(null);
  const [highlightBeat, setHighlightBeat] = useState<number | null>(null);
  const [sound, setSound] = useState(false);
  const [playingStep, setPlayingStep] = useState<number | null>(null);
  const [auditionPlaying, setAuditionPlaying] = useState(false);

  const engineRef = useRef<AudioEngine | null>(null);
  engineRef.current ??= createAudioEngine();
  const soundRef = useRef(false);
  soundRef.current = sound;
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const playTokenRef = useRef(0);

  useEffect(() => () => {
    playTokenRef.current++;
    for (const timer of timersRef.current) clearTimeout(timer);
    timersRef.current = [];
    engineRef.current?.dispose();
  }, []);

  const effectivePrefix = reviewPrefix === null ? (record?.moves.length ?? 0) : reviewPrefix;
  const rootState = useMemo(
    () => (record ? stateAtPrefix(record.config, record.moves, effectivePrefix) : null),
    [record, effectivePrefix],
  );

  // 每次局面 / 配置 / 搜索预算变化都重算应对树——重开对局同理。
  useEffect(() => {
    if (phase !== 'play' || !record || !rootState) return;
    let cancelled = false;
    setAnalyzing(true);
    const timer = window.setTimeout(() => {
      const result = analyzeDuel(rootState, record.config, cap);
      if (!cancelled) {
        setAnalysis(result);
        setAnalyzing(false);
      }
    }, 24);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [phase, record, rootState, cap]);

  const cursor = useMemo(
    () => (record && rootState ? resolvePath(rootState, record.config, cursorPath) : null),
    [record, rootState, cursorPath],
  );
  const viewSnapshot: DuelSnapshot | null = useMemo(
    () => (record && rootState ? simulateDuel((cursor?.state ?? rootState).grid, record.config) : null),
    [record, rootState, cursor],
  );

  function stopPlayback() {
    playTokenRef.current += 1;
    for (const timer of timersRef.current) clearTimeout(timer);
    timersRef.current = [];
    setAuditionPlaying(false);
    setPlayingStep(null);
    engineRef.current?.stop();
  }

  async function ensureAudio(): Promise<boolean> {
    try { await engineRef.current?.unlock(); return true; }
    catch { return false; }
  }

  function playBeat(beat: number, snapshot: DuelSnapshot) {
    if (!record) return;
    stopPlayback();
    setSound(true);
    soundRef.current = true;
    void ensureAudio().then(ok => {
      if (!ok) { setArchiveStatus('浏览器未能启动声音，可继续无声试听事件高亮。'); return; }
      const events = snapshot.stepEvents[beat - 1] ?? [];
      engineRef.current?.play(mapEvents(events, defaultVoices, record.config.size));
    });
  }

  function playAll(snapshot: DuelSnapshot) {
    if (!record) return;
    stopPlayback();
    setSound(true);
    soundRef.current = true;
    setAuditionPlaying(true);
    void ensureAudio();
    const token = ++playTokenRef.current;
    let step = 1;
    const run = () => {
      if (token !== playTokenRef.current) return;
      if (step > snapshot.maxBeat) {
        setAuditionPlaying(false);
        setPlayingStep(null);
        return;
      }
      setPlayingStep(step);
      const events = snapshot.stepEvents[step - 1] ?? [];
      void ensureAudio().then(() => {
        if (token === playTokenRef.current) engineRef.current?.play(mapEvents(events, defaultVoices, record.config.size));
      });
      const timer = setTimeout(() => { step += 1; run(); }, 300);
      timersRef.current.push(timer);
    };
    run();
  }

  function persist(next: DuelRecord) {
    setRecord(next);
    setRecords(previous => upsertDuelRecord(previous, next));
  }

  function handleCommit(index: number) {
    if (!record || record.status !== 'playing') return;
    if (reviewPrefix !== null) { setArchiveStatus('历史决策点只能试听；请返回当前对局后再落子。'); return; }
    try {
      const next = commitDuelMove(record, index);
      stopPlayback();
      persist(next);
      setCursorPath([]);
      setHighlightBeat(null);
      if (next.status === 'finished' && next.settlement && soundRef.current) {
        playAll(next.settlement.snapshot);
      }
    } catch (error) {
      setArchiveStatus(error instanceof Error ? error.message : '落子失败');
    }
  }

  function startGame(draft: DuelDraft) {
    const config = createDuelConfig(draft);
    const next = createDuelRecord(config, draft.name || config.name);
    stopPlayback();
    setRecord(next);
    setRecords(previous => upsertDuelRecord(previous, next));
    setPhase('play');
    setReviewPrefix(null);
    setCursorPath([]);
    setHighlightBeat(null);
    setAnalysis(null);
    setArchiveStatus('配置已锁定，对局自动存档。点击棋盘或应对树落下第一手。');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openRecord(rec: DuelRecord) {
    const reopened = reopenDuelRecord(rec);
    stopPlayback();
    setRecord(reopened);
    setRecords(previous => upsertDuelRecord(previous, reopened));
    setPhase('play');
    setReviewPrefix(null);
    setCursorPath([]);
    setHighlightBeat(null);
    setAnalysis(null);
    setArchiveStatus(`已重新打开「${reopened.name}」：${reopened.moves.length} 手输入与预算变化已重放，每个判断均重新计算。`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleImport(text: string) {
    if (!text) { setArchiveStatus('文件过大或为空，未能导入。'); return; }
    try {
      const rec = importDuelText(text);
      openRecord(rec);
    } catch (error) {
      setArchiveStatus(error instanceof Error ? error.message : '导入失败');
    }
  }

  function toggleSound() {
    const next = !sound;
    setSound(next);
    soundRef.current = next;
    if (!next) { stopPlayback(); engineRef.current?.stop(); }
    else void ensureAudio().then(ok => { if (!ok) setArchiveStatus('浏览器未能启动声音，可继续无声分析。'); });
  }

  const boardMarkers: BoardMarker[] = useMemo(() => {
    if (cursor && cursor.steps.length > 0) {
      return cursor.steps.map((step, order) => ({ index: step.action.index, tone: 'path' as const, order }));
    }
    if (!record) return [];
    const last = reviewPrefix === null ? record.moves[record.moves.length - 1]
      : reviewPrefix > 0 ? record.moves[reviewPrefix - 1] : undefined;
    return last ? [{ index: last.index, tone: last.player === 0 ? 'p0' as const : 'p1' as const }] : [];
  }, [cursor, record, reviewPrefix]);

  const highlightedEvents = useMemo(() => {
    if (!viewSnapshot || highlightBeat === null) return [];
    return viewSnapshot.stepEvents[highlightBeat - 1] ?? [];
  }, [viewSnapshot, highlightBeat]);

  const canCommitLive = phase === 'play' && !!record && record.status === 'playing' && reviewPrefix === null && cursorPath.length === 0;
  const auditionPathText = cursor && cursor.steps.length > 0
    ? cursor.steps.map(step => `P${step.player + 1}${step.before === 1 ? '删' : '增'}(${step.action.x},${step.action.y})`).join(' → ')
    : '';
  const reviewingMove = reviewPrefix !== null && record ? record.moves[reviewPrefix] : undefined;

  const header = <header className="duel-header">
    <div className="duel-title-block">
      <span className="eyebrow">ADVERSARIAL CELL DUET</span>
      <h1>对抗式细胞二重奏</h1>
      <p>同一棋盘 · 轮流增删 · 有限预算 · 指定拍点争夺各自的出生 / 消亡音型</p>
    </div>
    <div className="duel-header-actions">
      <button className={sound ? 'sound-button active' : 'sound-button'} aria-pressed={sound} onClick={toggleSound}>{sound ? '♫ 声音开' : '♫ 声音关'}</button>
      <button onClick={() => record && exportDuelRecord(record)} disabled={!record}>导出对局</button>
      <button className="primary-button" onClick={() => { stopPlayback(); setPhase('setup'); }}>新开 / 配置</button>
    </div>
  </header>;

  const archivePanel = <DuelArchivePanel records={records} currentId={record?.id} status={archiveStatus}
    onOpen={openRecord} onExport={exportDuelRecord}
    onDelete={id => setRecords(previous => removeDuelRecord(previous, id))} onImport={handleImport} />;

  const footer = <footer className="duel-footer">
    <span>保证达成 / 仅一条合作路线 / 搜索尚未完成——三种判断都来自对全部合法应手的有界穷举，单条高分演化不会被当作必胜。</span>
    <span className="mono">DUET / JDK–047</span>
  </footer>;

  if (phase === 'setup' || !record || !rootState || !viewSnapshot) {
    return <main className="duel-main">{header}{phase === 'setup' && <DuelSetup onStart={startGame} />}{archivePanel}{footer}</main>;
  }

  const boardState = cursor?.state ?? rootState;

  return <main className="duel-main">
    {header}
    <div className="duel-layout">
      <section className="panel duel-stage" aria-label="对决棋盘与拍点">
        <div className="duel-stage-top">
          <span className={`turn-dot p${rootState.turn}`} />
          <strong>{record.status === 'finished' ? '对局结束' : `轮到玩家${rootState.turn + 1} 行动`}</strong>
          <span className="mono stage-meta">{record.config.size}×{record.config.size} · 第 {record.moves.length} 手</span>
        </div>

        {cursorPath.length > 0 && <div className="audition-banner" role="status">
          <span>🎧 树路线试听：<b>{auditionPathText}</b> — 棋盘已自动进入该后继，下方拍点判分同步重算。</span>
          <span className="banner-actions">
            {cursorPath.length === 1 && reviewPrefix === null && record.status === 'playing' && cursor
              && <button className="commit-button" onClick={() => handleCommit(cursor.steps[0].action.index)}>采用此应手实战</button>}
            <button onClick={() => setCursorPath([])}>返回实战棋盘</button>
          </span>
        </div>}
        {reviewPrefix !== null && <div className="review-banner" role="status">
          <span>↶ 历史决策点重算：第 {reviewPrefix + 1} 手
            {reviewingMove ? `（P${reviewingMove.player + 1} ${reviewingMove.before === 1 ? '删' : '增'} (${reviewingMove.x},${reviewingMove.y})）` : ''}
            落子前的应对树；可改走任意应手试听。</span>
          <button onClick={() => setReviewPrefix(null)}>返回当前对局</button>
        </div>}

        <div className="duel-canvas-frame">
          <div className="zone-overlay zone-p0" style={{
            left: `${record.config.targets[0].zone.x0 / record.config.size * 100}%`,
            top: `${record.config.targets[0].zone.y0 / record.config.size * 100}%`,
            width: `${(record.config.targets[0].zone.x1 - record.config.targets[0].zone.x0 + 1) / record.config.size * 100}%`,
            height: `${(record.config.targets[0].zone.y1 - record.config.targets[0].zone.y0 + 1) / record.config.size * 100}%`,
          }}><span>P1 出生 · 拍{record.config.targets[0].beat}</span></div>
          <div className="zone-overlay zone-p1" style={{
            left: `${record.config.targets[1].zone.x0 / record.config.size * 100}%`,
            top: `${record.config.targets[1].zone.y0 / record.config.size * 100}%`,
            width: `${(record.config.targets[1].zone.x1 - record.config.targets[1].zone.x0 + 1) / record.config.size * 100}%`,
            height: `${(record.config.targets[1].zone.y1 - record.config.targets[1].zone.y0 + 1) / record.config.size * 100}%`,
          }}><span>P2 {record.config.targets[1].kind === 'birth' ? '出生' : '消亡'} · 拍{record.config.targets[1].beat}</span></div>
          <DuelCanvas config={record.config} grid={boardState.grid} events={highlightedEvents}
            markers={boardMarkers} interactive={canCommitLive} onCellClick={handleCommit}
            ariaLabel={`对抗棋盘，${canCommitLive ? '点击限定区域格子落子' : '当前为试听或回看局面'}`} />
          <div className="canvas-legend">
            <span><i className="legend-area" />橙色虚线＝限定动作区</span>
            <span><i className="legend-zone p0" />P1 目标</span>
            <span><i className="legend-zone p1" />P2 目标</span>
            <span><i className="legend-birth" />出生事件</span>
            <span><i className="legend-death" />消亡事件</span>
          </div>
        </div>

        <BeatTimeline config={record.config} snapshot={viewSnapshot} playingStep={playingStep}
          auditionPlaying={auditionPlaying} highlightBeat={highlightBeat} onHighlightBeat={setHighlightBeat}
          onPlayBeat={beat => playBeat(beat, viewSnapshot)} onPlayAll={() => playAll(viewSnapshot)} onStop={stopPlayback} />
      </section>

      <aside className="duel-side">
        <DuelStatusCard record={record} prefix={effectivePrefix} onReview={setReviewPrefix} />
        <DuelTreePanel config={record.config} rootState={rootState} analysis={analysis} analyzing={analyzing}
          cap={cap} onCapChange={setCap} cursorPath={cursorPath} onCursorPath={setCursorPath}
          onCommitMove={handleCommit} canCommit={reviewPrefix === null} status={record.status} />
      </aside>
    </div>

    {archivePanel}
    {footer}
  </main>;
}
