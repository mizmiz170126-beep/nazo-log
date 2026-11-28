import type { Catalog, CatalogEvent, Work } from './types';
import { db, getSetting, log, setSetting } from './db';

const CATALOG_URL = `${import.meta.env.BASE_URL}catalog/catalog.json`;

export interface CatalogLoad {
  catalog: Catalog;
  fromCache: boolean;
  diff?: CatalogDiff | null;
}

export interface CatalogDiff {
  from: string;
  to: string;
  added: { id: string; title: string }[];
  removed: { id: string; title: string }[];
  eventsAdded: { id: string; workId: string; title: string; venue?: string | null; startDate?: string | null }[];
  eventsChanged: { id: string; title: string; before: Partial<CatalogEvent>; after: Partial<CatalogEvent> }[];
}

const EMPTY: Catalog = { schema: 1, version: 'empty', generatedAt: '', organizers: [], works: [], events: [], sources: [] };

export async function loadCatalog(): Promise<CatalogLoad> {
  let fetched: Catalog | null = null;
  try {
    const res = await fetch(CATALOG_URL, { cache: 'no-cache' });
    if (res.ok) fetched = await res.json();
  } catch {
    /* オフライン */
  }
  const cached = await getSetting<Catalog | null>('catalogCache', null);
  if (!fetched) return { catalog: cached || EMPTY, fromCache: true };

  let diff: CatalogDiff | null = null;
  if (cached && cached.version !== fetched.version) {
    diff = diffCatalog(cached, fetched);
    await log('catalog', `公演カタログを更新しました（${cached.version} → ${fetched.version}）: 作品+${diff.added.length} / 開催+${diff.eventsAdded.length} / 変更${diff.eventsChanged.length}`, diff);
    await setSetting('lastCatalogDiff', diff);
  }
  if (!cached || cached.version !== fetched.version) await setSetting('catalogCache', fetched);
  return { catalog: fetched, fromCache: false, diff };
}

export function diffCatalog(a: Catalog, b: Catalog): CatalogDiff {
  const aw = new Map(a.works.map((w) => [w.id, w]));
  const bw = new Map(b.works.map((w) => [w.id, w]));
  const ae = new Map(a.events.map((e) => [e.id, e]));
  const title = (id: string) => bw.get(id)?.title || aw.get(id)?.title || id;
  const fields: (keyof CatalogEvent)[] = ['startDate', 'endDate', 'venue', 'price', 'ticketUrl'];
  const eventsChanged: CatalogDiff['eventsChanged'] = [];
  const eventsAdded: CatalogDiff['eventsAdded'] = [];
  for (const e of b.events) {
    const old = ae.get(e.id);
    if (!old) {
      eventsAdded.push({ id: e.id, workId: e.workId, title: title(e.workId), venue: e.venue, startDate: e.startDate });
      continue;
    }
    const before: Partial<CatalogEvent> = {}, after: Partial<CatalogEvent> = {};
    for (const f of fields) if ((old[f] ?? null) !== (e[f] ?? null)) { (before as any)[f] = old[f]; (after as any)[f] = e[f]; }
    if (Object.keys(after).length) eventsChanged.push({ id: e.id, title: title(e.workId), before, after });
  }
  return {
    from: a.version,
    to: b.version,
    added: b.works.filter((w) => !aw.has(w.id)).map((w) => ({ id: w.id, title: w.title })),
    removed: a.works.filter((w) => !bw.has(w.id)).map((w) => ({ id: w.id, title: w.title })),
    eventsAdded,
    eventsChanged,
  };
}

/** ユーザー追加作品をカタログ形式に揃える */
export function asUserWork(w: Partial<Work> & { title: string }): Work {
  return {
    id: w.id!, title: w.title, fullTitle: w.fullTitle ?? null, aliases: w.aliases ?? [], organizerId: w.organizerId ?? '',
    producer: w.producer ?? null, series: w.series ?? null, format: w.format ?? 'その他', kind: w.kind ?? 'work',
    parentId: w.parentId ?? null, versionOf: w.versionOf ?? null, kvUrl: w.kvUrl ?? null, officialUrl: w.officialUrl ?? null,
    synopsis: w.synopsis ?? null, timeLimit: w.timeLimit ?? null, duration: w.duration ?? null, teamSize: w.teamSize ?? null,
    difficulty: w.difficulty ?? null, notes: w.notes ?? [], sourceIds: w.sourceIds ?? [], lastVerified: w.lastVerified ?? '',
    origin: 'user', designated: false,
  };
}

export async function catalogStats() {
  const c = await getSetting<Catalog | null>('catalogCache', null);
  return c ? { version: c.version, works: c.works.length, events: c.events.length } : null;
}

export { db };
