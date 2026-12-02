export type {
  PlayerId,
  DuelEventKind,
  Rect,
  DuelTarget,
  TieRule,
  DuelConfig,
  DuelMove,
  TargetCheck,
  DuelSnapshot,
  DuelSettlement,
  DuelStatus,
  DuelRecord,
  CandidateClass,
  LegalAction,
  RootState,
} from './model/duelTypes';
export {
  defaultDuelDraft,
  SCENARIO_PRESETS,
  createDuelConfig,
  makeDuelSeed,
  zoneRect,
  clampRect,
  centerRect,
  ZONE_PRESET_LABELS,
  SEARCH_CAP_OPTIONS,
  TUNED_SEED_8,
} from './model/duelScenarios';
export type { DuelDraft, TargetDraft, ZonePresetId, SeedKind, ScenarioPreset } from './model/duelScenarios';
export {
  rectContains,
  rectCells,
  listLegalActions,
  toggleCell,
  usedBudgets,
  turnAfterMoves,
  isTerminal,
  replayMoves,
  stateAtPrefix,
  settleOutcome,
  simulateDuel,
} from './lib/duelEngine';
export {
  analyzeDuel,
  resolvePath,
  pathKey,
  classifyCandidate,
  focusWinLeafCount,
  focusGoalLeafCount,
  CLASS_LABEL,
  CLASS_HINT,
} from './lib/duelTree';
export type { NodeVerdict, CandidateAnalysis, AnalysisResult, NodeMove, ResolvedPath } from './lib/duelTree';
export {
  createDuelRecord,
  commitDuelMove,
  validateDuelRecord,
  parseDuelRecord,
  reopenDuelRecord,
  currentGrid,
  currentTurn,
} from './lib/duelRecord';
export {
  loadDuelRecords,
  upsertDuelRecord,
  removeDuelRecord,
  exportDuelRecord,
  importDuelText,
} from './lib/duelStorage';
export { DuelApp } from './ui/DuelApp';
