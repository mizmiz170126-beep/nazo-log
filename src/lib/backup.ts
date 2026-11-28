import JSZip from 'jszip';
import { db, log, SCHEMA_VERSION, SYNC_TABLES, type SyncTableName } from './db';
import type { Attachment, Candidate, WorkView } from './types';
import { STATUS_LABEL } from './types';
import { base64ToBlob, blobToBase64 } from './image';
import { effectiveStatus } from './actions';
import { uid } from './util';

export interface ExportFile {
  app: 'nazolog';
  format: 1;
  schemaVersion: number;
  exportedAt: string;
  tables: Partial<Record<SyncTableName, any[]>>;
  settings?: { key: string; value: unknown; updatedAt: number }[];
  attachmentsMeta: Omit<Attachment, 'blob'>[];
  /** JSON単体エクスポート時のみ（ZIPでは attachments/ フォルダに格納） */
  attachmentsData?: Record<string, string>;
}

const PORTABLE_SETTINGS = ['theme', 'scoreStep', 'libraryView', 'homeSections'];

export async function collectExport(includeAttachmentData: boolean): Promise<ExportFile> {
  const tables: ExportFile['tables'] = {};
  for (const t of SYNC_TABLES) tables[t] = await (db as any)[t].toArray();
  const atts = await db.attachments.toArray();
  const out: ExportFile = {
    app: 'nazolog',
    format: 1,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    tables,
    settings: (await db.settings.bulkGet(PORTABLE_SETTINGS)).filter(Boolean) as any,
    attachmentsMeta: atts.map(({ blob, ...m }) => m),
  };
  if (includeAttachmentData) {
    out.attachmentsData = {};
    for (const a of atts) if (!a.deleted) out.attachmentsData[a.id] = await blobToBase64(a.blob);
  }
  return out;
}

export async function exportZip(): Promise<Blob> {
  const data = await collectExport(false);
  const zip = new JSZip();
  zip.file('data.json', JSON.stringify(data, null, 1));
  zip.file('README.txt', 'NAZO LOG バックアップ\n- data.json: 全記録（作品状態・参加記録・評価・感想・制作ノート・タグ・評価項目・ランキング・自作作品）\n- attachments/: 写真などの添付ファイル\nアプリの「データ管理 → バックアップから復元」で読み込めます。\n');
  const atts = await db.attachments.toArray();
  for (const a of atts) if (!a.deleted) zip.file(`attachments/${a.id}`, a.blob);
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

/** LWW（最終更新優先）でレコードを統合 */
export function mergeLWW<T extends { id: string; updatedAt: number }>(local: T[], remote: T[]): { merged: T[]; changed: T[] } {
  const map = new Map(local.map((r) => [r.id, r]));
  const changed: T[] = [];
  for (const r of remote) {
    const l = map.get(r.id);
    if (!l || (r.updatedAt || 0) > (l.updatedAt || 0)) {
      map.set(r.id, r);
      changed.push(r);
    }
  }
  return { merged: [...map.values()], changed };
}

export async function importExport(file: ExportFile, mode: 'merge' | 'replace', blobs?: Map<string, Blob>) {
  if (file.app !== 'nazolog') throw new Error('NAZO LOG のバックアップファイルではありません');
  if (file.schemaVersion > SCHEMA_VERSION) throw new Error('新しいバージョンのアプリで作られたバックアップです。アプリを更新してください');
  let count = 0;
  const tables = [...SYNC_TABLES.map((t) => (db as any)[t]), db.attachments, db.settings];
  await db.transaction('rw', tables, async () => {
    if (mode === 'replace') {
      for (const t of SYNC_TABLES) await (db as any)[t].clear();
      await db.attachments.clear();
    }
    for (const t of SYNC_TABLES) {
      const incoming = (file.tables[t] || []).map(migrateRecord(t, file.schemaVersion));
      if (mode === 'replace') {
        await (db as any)[t].bulkPut(incoming);
        count += incoming.length;
      } else {
        const local = await (db as any)[t].toArray();
        const { changed } = mergeLWW(local, incoming);
        await (db as any)[t].bulkPut(changed);
        count += changed.length;
      }
    }
    for (const m of file.attachmentsMeta || []) {
      const blob = blobs?.get(m.id) || (file.attachmentsData?.[m.id] ? base64ToBlob(file.attachmentsData[m.id], m.mime) : null);
      const cur = await db.attachments.get(m.id);
      if (cur && cur.updatedAt >= m.updatedAt) continue;
      if (!blob && !m.deleted) continue;
      await db.attachments.put({ ...m, blob: blob || new Blob() } as Attachment);
    }
    for (const s of file.settings || []) await db.settings.put(s);
  });
  await log(mode === 'replace' ? 'restore' : 'import', `${mode === 'replace' ? '復元' : '取り込み'}しました（${count}件のレコード）`);
  return count;
}

/** 将来のスキーマ変更用。古いバックアップを読み込むときに各レコードを変換する */
function migrateRecord(_table: SyncTableName, _fromVersion: number) {
  return (r: any) => r;
}

export async function importBackupFile(f: File, mode: 'merge' | 'replace') {
  if (f.name.endsWith('.zip') || f.type.includes('zip')) {
    const zip = await JSZip.loadAsync(f);
    const dataFile = zip.file('data.json');
    if (!dataFile) throw new Error('data.json が見つかりません');
    const data = JSON.parse(await dataFile.async('string')) as ExportFile;
    const blobs = new Map<string, Blob>();
    for (const m of data.attachmentsMeta || []) {
      const z = zip.file(`attachments/${m.id}`);
      if (z) blobs.set(m.id, new Blob([await z.async('arraybuffer')], { type: m.mime }));
    }
    return importExport(data, mode, blobs);
  }
  const data = JSON.parse(await f.text()) as ExportFile;
  return importExport(data, mode);
}

// ---- CSV
function csvCell(v: unknown) {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCSV(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const head = Object.keys(rows[0]);
  return '﻿' + [head.join(','), ...rows.map((r) => head.map((h) => csvCell(r[h])).join(','))].join('\n');
}

export function participationsCSV(works: WorkView[], criteriaNames: Map<string, string>) {
  const rows: Record<string, unknown>[] = [];
  for (const w of works) {
    for (const p of w.participations) {
      const r = w.review;
      const row: Record<string, unknown> = {
        参加日: p.date, 時刻: p.time, 公演名: w.title, 制作団体: w.organizerName, 形式: w.format, 会場: p.venue,
        結果: p.result === 'success' ? '成功' : p.result === 'fail' ? '失敗' : '', 残り時間: p.remainingTime, クリア時間: p.clearTime,
        延長: p.extended ? 'あり' : '', ヒント: p.hintCount, 人数: p.partySize, 同行者: p.companions, 金額: p.price, 貢献度: p.contribution,
        総合評価: r?.overall, 一言感想: r?.oneLiner, メモ: p.memo,
      };
      for (const [id, name] of criteriaNames) row[name] = r?.scores?.[id] ?? '';
      rows.push(row);
    }
  }
  return toCSV(rows);
}

export function worksCSV(works: WorkView[]) {
  return toCSV(
    works.map((w) => ({
      id: w.id, 公演名: w.title, 制作団体: w.organizerName, 形式: w.format, 状態: STATUS_LABEL[effectiveStatus(w)],
      お気に入り: w.state?.favorite ? '★' : '', 参加回数: w.participations.filter((p) => !p.planned).length, 総合評価: w.review?.overall ?? '',
      一言感想: w.review?.oneLiner ?? '', 開催: w.events.map((e) => `${e.pref || ''}${e.venue ? ' ' + e.venue : ''} ${e.startDate || ''}〜${e.endDate || ''}`).join(' / '),
      公式サイト: w.officialUrl ?? '', 出典: w.origin === 'user' ? '手動追加' : 'カタログ',
    })),
  );
}

// ---- CSV/JSON から新規公演候補を一括取り込み（承認制）
const COLS: Record<string, keyof Candidate> = {
  title: 'title', 公演名: 'title', organizer: 'organizer', 制作団体: 'organizer', org: 'organizer', url: 'url', 公式サイト: 'url',
  pref: 'pref', 都道府県: 'pref', venue: 'venue', 会場: 'venue', start: 'startDate', 開始日: 'startDate', end: 'endDate', 終了日: 'endDate',
  format: 'format', 形式: 'format',
};
function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export async function importCandidates(f: File): Promise<number> {
  const text = await f.text();
  let items: Record<string, string>[] = [];
  if (f.name.endsWith('.json') || f.name.endsWith('.jsonl')) {
    const t = text.trim();
    items = t.startsWith('[') ? JSON.parse(t) : t.split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } else {
    const [head, ...rest] = parseCSV(text);
    items = rest.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
  }
  const cands: Candidate[] = [];
  for (const it of items) {
    const c: any = { id: 'cand_' + uid(10), detectedAt: new Date().toISOString().slice(0, 10), source: `import:${f.name}`, kind: 'new', state: 'pending' };
    for (const [k, v] of Object.entries(it)) if (COLS[k] && v) c[COLS[k]] = String(v).trim();
    if (it.start && !c.startDate) c.startDate = it.start;
    if (c.title) cands.push(c);
  }
  await db.candidates.bulkPut(cands);
  await log('candidate', `${f.name} から公演候補を${cands.length}件取り込みました（未承認）`);
  return cands.length;
}
