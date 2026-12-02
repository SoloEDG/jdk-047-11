import type { DuelRecord } from '../model/duelTypes';
import { parseDuelRecord } from './duelRecord';

const KEY = 'cellular-duels-v1';
const MAX_RECORDS = 8;

export function saveDuelRecords(records: DuelRecord[]): void {
  localStorage.setItem(KEY, JSON.stringify(records.slice(0, MAX_RECORDS)));
}

export function loadDuelRecords(): { records: DuelRecord[]; error: string } {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { records: [], error: '' };
    const values: unknown = JSON.parse(raw);
    if (!Array.isArray(values) || values.length > MAX_RECORDS) throw new Error('无效对局档案');
    const records: DuelRecord[] = [];
    for (const value of values) records.push(parseDuelRecord(JSON.stringify(value)));
    return { records, error: '' };
  } catch {
    return { records: [], error: '对抗对局档案无法读取，可重新导入下载的对局文件。' };
  }
}

export function upsertDuelRecord(records: DuelRecord[], record: DuelRecord): DuelRecord[] {
  const next = [record, ...records.filter(item => item.id !== record.id)].slice(0, MAX_RECORDS);
  try {
    saveDuelRecords(next);
  } catch {
    // 配额不足时仍保留内存中的对局，并允许导出。
  }
  return next;
}

export function removeDuelRecord(records: DuelRecord[], id: string): DuelRecord[] {
  const next = records.filter(item => item.id !== id);
  try { saveDuelRecords(next); } catch { /* 内存列表仍更新 */ }
  return next;
}

export function exportDuelRecord(record: DuelRecord): void {
  const blob = new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `cellular-duel-${record.id}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function importDuelText(text: string): DuelRecord {
  return parseDuelRecord(text);
}
