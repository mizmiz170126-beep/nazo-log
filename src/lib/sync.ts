/**
 * PC・スマホ間の同期（GitHub 非公開リポジトリ方式・無料）
 *
 * - 自分専用の「非公開」リポジトリ（例: nazolog-data）に data.json と attachments/ を保存
 * - Fine-grained Personal Access Token（対象リポジトリのみ・Contents: Read and write）を端末ごとに入力
 * - トークンは端末内 IndexedDB にのみ保存し、エクスポートや同期データには含めない
 * - 競合はレコード単位の最終更新優先（LWW）。削除は deleted フラグ（トゥームストーン）で伝播
 * - アプリ本体（公開リポジトリ）には個人データを一切書き込まない
 */
import { db, getSetting, log, setSetting, SYNC_TABLES } from './db';
import { collectExport, mergeLWW, type ExportFile } from './backup';
import type { Attachment } from './types';
import { base64ToBlob, blobToBase64 } from './image';

export interface SyncConfig {
  owner: string;
  repo: string;
  branch: string;
  dir: string;
  token: string;
  auto: boolean;
}
export const DEFAULT_SYNC: SyncConfig = { owner: '', repo: 'nazolog-data', branch: 'main', dir: 'nazolog', token: '', auto: true };

export const getSyncConfig = () => getSetting<SyncConfig>('syncConfig', DEFAULT_SYNC);
export const saveSyncConfig = (c: SyncConfig) => setSetting('syncConfig', c);

const API = 'https://api.github.com';

function enc(s: string) {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function dec(b64: string) {
  const bin = atob(b64.replace(/\n/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

async function gh(cfg: SyncConfig, path: string, init: RequestInit = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${cfg.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.headers || {}),
    },
  });
  return res;
}

const contentsPath = (cfg: SyncConfig, p: string) => `/repos/${cfg.owner}/${cfg.repo}/contents/${cfg.dir}/${p}`;

async function getFile(cfg: SyncConfig, p: string): Promise<{ sha: string; text: string } | null> {
  const res = await gh(cfg, `${contentsPath(cfg, p)}?ref=${encodeURIComponent(cfg.branch)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub読込エラー ${res.status}: ${await res.text()}`);
  const j = await res.json();
  if (j.content) return { sha: j.sha, text: dec(j.content) };
  // 1MB超はblob APIで取得
  const b = await gh(cfg, `/repos/${cfg.owner}/${cfg.repo}/git/blobs/${j.sha}`);
  if (!b.ok) throw new Error(`GitHub読込エラー ${b.status}`);
  const bj = await b.json();
  return { sha: j.sha, text: dec(bj.content) };
}

async function putFile(cfg: SyncConfig, p: string, base64: string, sha: string | undefined, message: string) {
  const res = await gh(cfg, contentsPath(cfg, p), {
    method: 'PUT',
    body: JSON.stringify({ message, content: base64, branch: cfg.branch, ...(sha ? { sha } : {}) }),
  });
  if (res.status === 409 || res.status === 422) return 'conflict' as const;
  if (!res.ok) throw new Error(`GitHub書込エラー ${res.status}: ${await res.text()}`);
  return (await res.json()).content.sha as string;
}

async function listAttachments(cfg: SyncConfig): Promise<Set<string>> {
  const res = await gh(cfg, `${contentsPath(cfg, 'attachments')}?ref=${encodeURIComponent(cfg.branch)}`);
  if (res.status === 404) return new Set();
  if (!res.ok) throw new Error(`GitHub読込エラー ${res.status}`);
  const arr = (await res.json()) as { name: string }[];
  return new Set(arr.map((x) => x.name));
}

async function getAttachment(cfg: SyncConfig, id: string, mime: string): Promise<Blob | null> {
  const res = await gh(cfg, `${contentsPath(cfg, 'attachments/' + id)}?ref=${encodeURIComponent(cfg.branch)}`);
  if (!res.ok) return null;
  const j = await res.json();
  let content = j.content as string;
  if (!content) {
    const b = await gh(cfg, `/repos/${cfg.owner}/${cfg.repo}/git/blobs/${j.sha}`);
    content = (await b.json()).content;
  }
  return base64ToBlob(content.replace(/\n/g, ''), mime);
}

export async function testConnection(cfg: SyncConfig) {
  const res = await gh(cfg, `/repos/${cfg.owner}/${cfg.repo}`);
  if (res.status === 404) throw new Error('リポジトリが見つかりません（名前・トークンの対象リポジトリを確認してください）');
  if (!res.ok) throw new Error(`接続エラー ${res.status}`);
  const j = await res.json();
  if (!j.private) throw new Error('このリポジトリは公開(Public)です。個人データ保護のため、非公開(Private)リポジトリを指定してください。');
  return j.full_name as string;
}

let running = false;
export async function syncNow(onProgress?: (msg: string) => void): Promise<string> {
  if (running) return '同期中です';
  const cfg = await getSyncConfig();
  if (!cfg.owner || !cfg.repo || !cfg.token) throw new Error('同期設定が未入力です');
  running = true;
  try {
    await testConnection(cfg);
    let pulled = 0;
    for (let attempt = 0; attempt < 3; attempt++) {
      onProgress?.('リモートのデータを取得中…');
      const remote = await getFile(cfg, 'data.json');
      if (remote) {
        const data = JSON.parse(remote.text) as ExportFile;
        pulled = await applyRemote(data, cfg, onProgress);
      }
      onProgress?.('ローカルのデータを送信中…');
      const local = await collectExport(false);
      const sha = await putFile(cfg, 'data.json', enc(JSON.stringify(local)), remote?.sha, `sync from ${navigator.platform || 'device'} ${new Date().toISOString()}`);
      if (sha === 'conflict') continue; // 他端末が先に書き込んだ → 取り直して再統合
      break;
    }
    onProgress?.('写真をアップロード中…');
    const remoteAtts = await listAttachments(cfg);
    const atts = await db.attachments.toArray();
    let up = 0;
    for (const a of atts) {
      if (a.deleted || remoteAtts.has(a.id) || !a.blob.size) continue;
      await putFile(cfg, `attachments/${a.id}`, await blobToBase64(a.blob), undefined, `attachment ${a.id}`);
      up++;
    }
    const msg = `同期完了：受信${pulled}件・写真送信${up}件`;
    await setSetting('lastSyncAt', Date.now());
    try { localStorage.removeItem(DIRTY_KEY); } catch { /* noop */ }
    await log('sync', msg);
    return msg;
  } finally {
    running = false;
  }
}

async function applyRemote(data: ExportFile, cfg: SyncConfig, onProgress?: (m: string) => void) {
  let n = 0;
  await db.transaction('rw', SYNC_TABLES.map((t) => (db as any)[t]), async () => {
    for (const t of SYNC_TABLES) {
      const local = await (db as any)[t].toArray();
      const { changed } = mergeLWW(local, data.tables[t] || []);
      if (changed.length) await (db as any)[t].bulkPut(changed);
      n += changed.length;
    }
  });
  // 添付：メタ情報を統合し、手元にないファイルを取得
  for (const m of data.attachmentsMeta || []) {
    const cur = await db.attachments.get(m.id);
    if (cur && cur.updatedAt >= m.updatedAt) continue;
    if (m.deleted) {
      if (cur) await db.attachments.put({ ...cur, deleted: true, updatedAt: m.updatedAt });
      continue;
    }
    onProgress?.('写真を取得中…');
    const blob = cur?.blob?.size ? cur.blob : await getAttachment(cfg, m.id, m.mime);
    if (blob) await db.attachments.put({ ...(m as Omit<Attachment, 'blob'>), blob } as Attachment);
    n++;
  }
  return n;
}

// ---- 変更検知（自動同期用）
export function installDirtyTracking() {
  // フック内で別テーブルに書くとトランザクション外アクセスになるため localStorage を使う
  const mark = () => {
    try { localStorage.setItem(DIRTY_KEY, String(Date.now())); } catch { /* noop */ }
  };
  for (const t of [...SYNC_TABLES, 'attachments'] as const) {
    const table = (db as any)[t];
    table.hook('creating', mark);
    table.hook('updating', mark);
  }
}
export const DIRTY_KEY = 'nazolog.dirty';
export function isDirty() {
  try { return !!localStorage.getItem(DIRTY_KEY); } catch { return false; }
}
