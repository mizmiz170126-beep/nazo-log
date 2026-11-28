import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, ensureSeed } from './db';
import { loadCatalog, type CatalogDiff } from './catalog';
import type { Catalog, CatalogEvent, Criterion, Participation, Review, Tag, Work, WorkState, WorkView } from './types';

interface DataCtx {
  ready: boolean;
  catalog: Catalog | null;
  catalogFromCache: boolean;
  catalogDiff: CatalogDiff | null;
  works: WorkView[];
  byId: Map<string, WorkView>;
  organizers: Map<string, string>;
  criteria: Criterion[];
  tags: Tag[];
  tagById: Map<string, Tag>;
  participations: Participation[];
  attachmentUrls: Map<string, string>;
}

const Ctx = createContext<DataCtx | null>(null);

export function orgName(organizers: Map<string, string>, id: string) {
  if (id?.startsWith('u:')) return id.slice(2) || '（制作団体未設定）';
  return organizers.get(id) || '（制作団体未確認）';
}

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [diff, setDiff] = useState<CatalogDiff | null>(null);
  const [seeded, setSeeded] = useState(false);

  useEffect(() => {
    ensureSeed().then(() => setSeeded(true));
    loadCatalog().then((r) => {
      setCatalog(r.catalog);
      setFromCache(r.fromCache);
      setDiff(r.diff ?? null);
    });
  }, []);

  const states = useLiveQuery(() => db.workStates.toArray(), [], [] as WorkState[]);
  const participations = useLiveQuery(() => db.participations.filter((p) => !p.deleted).toArray(), [], [] as Participation[]);
  const reviews = useLiveQuery(() => db.reviews.filter((r) => !r.deleted).toArray(), [], [] as Review[]);
  const criteria = useLiveQuery(() => db.criteria.orderBy('order').filter((c) => !c.deleted).toArray(), [], [] as Criterion[]);
  const tags = useLiveQuery(() => db.tags.orderBy('order').filter((t) => !t.deleted).toArray(), [], [] as Tag[]);
  const userWorks = useLiveQuery(() => db.userWorks.filter((w) => !w.deleted).toArray(), [], [] as (Work & { updatedAt: number })[]);
  const userEvents = useLiveQuery(() => db.userEvents.filter((e) => !e.deleted).toArray(), [], [] as (CatalogEvent & { updatedAt: number })[]);
  // KV・サムネイル用に kind=kv の添付のみ objectURL 化
  const kvAttachments = useLiveQuery(() => db.attachments.where('kind').equals('kv').filter((a) => !a.deleted).toArray(), [], []);

  const attachmentUrls = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of kvAttachments) m.set(a.id, URL.createObjectURL(a.blob));
    return m;
  }, [kvAttachments]);
  useEffect(() => () => attachmentUrls.forEach((u) => URL.revokeObjectURL(u)), [attachmentUrls]);

  const value = useMemo<DataCtx>(() => {
    const organizers = new Map<string, string>((catalog?.organizers || []).map((o) => [o.id, o.name]));
    const eventsByWork = new Map<string, CatalogEvent[]>();
    for (const e of [...(catalog?.events || []), ...userEvents.map((e) => ({ ...e, origin: 'user' as const }))]) {
      const arr = eventsByWork.get(e.workId) || [];
      arr.push(e);
      eventsByWork.set(e.workId, arr);
    }
    const stateById = new Map(states.filter((s) => !s.deleted).map((s) => [s.id, s]));
    const reviewById = new Map(reviews.map((r) => [r.workId, r]));
    const partsByWork = new Map<string, Participation[]>();
    for (const p of participations) {
      const arr = partsByWork.get(p.workId) || [];
      arr.push(p);
      partsByWork.set(p.workId, arr);
    }
    const base = new Map<string, Work>();
    for (const w of catalog?.works || []) base.set(w.id, { ...w, origin: 'catalog' });
    for (const w of userWorks) base.set(w.id, { ...w, origin: 'user' });
    // カタログから消えた作品でも、関わった記録があればスナップショットから復元
    const missing = new Set<string>();
    for (const s of stateById.values()) {
      if (!base.has(s.id) && s.snapshot) {
        base.set(s.id, s.snapshot.work);
        missing.add(s.id);
        if (!eventsByWork.has(s.id)) eventsByWork.set(s.id, s.snapshot.events);
        organizers.set(s.snapshot.work.organizerId, s.snapshot.organizerName);
      }
    }
    for (const p of participations) {
      if (!base.has(p.workId)) {
        base.set(p.workId, { id: p.workId, title: '（不明な作品）', aliases: [], organizerId: '', format: 'その他', kind: 'work', notes: [], sourceIds: [], lastVerified: '' });
        missing.add(p.workId);
      }
    }

    const works: WorkView[] = [];
    for (const w of base.values()) {
      const state = stateById.get(w.id);
      const ps = (partsByWork.get(w.id) || []).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      const dates = ps.map((p) => p.date).filter(Boolean) as string[];
      const kv = state?.customKvAttachmentId ? attachmentUrls.get(state.customKvAttachmentId) : state?.customKvUrl || w.kvUrl || null;
      works.push({
        ...w,
        organizerName: orgName(organizers, w.organizerId),
        events: (eventsByWork.get(w.id) || []).sort((a, b) => (a.startDate || '9').localeCompare(b.startDate || '9')),
        state,
        review: reviewById.get(w.id),
        participations: ps,
        kv,
        firstDate: dates.length ? dates[dates.length - 1] : null,
        lastDate: dates[0] || null,
        years: [...new Set(dates.map((d) => Number(d.slice(0, 4))))],
        missingFromCatalog: missing.has(w.id),
      });
    }
    return {
      ready: !!catalog && seeded,
      catalog,
      catalogFromCache: fromCache,
      catalogDiff: diff,
      works,
      byId: new Map(works.map((w) => [w.id, w])),
      organizers,
      criteria,
      tags,
      tagById: new Map(tags.map((t) => [t.id, t])),
      participations,
      attachmentUrls,
    };
  }, [catalog, seeded, fromCache, diff, states, participations, reviews, criteria, tags, userWorks, userEvents, attachmentUrls]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useData() {
  const v = useContext(Ctx);
  if (!v) throw new Error('DataProvider missing');
  return v;
}
