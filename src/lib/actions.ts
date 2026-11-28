import { db, log } from './db';
import type {
  Attachment, CatalogEvent, Criterion, IdeaCard, MyRanking, Participation, Review, Tag, WatchStatus, Work, WorkState, WorkView,
} from './types';
import { uid } from './util';
import { asUserWork } from './catalog';

const now = () => Date.now();

export function effectiveStatus(w: WorkView): WatchStatus {
  const s = w.state?.status;
  if (s && s !== 'none') return s;
  if (w.participations.some((p) => !p.planned)) return 'done';
  if (w.participations.some((p) => p.planned)) return 'planned';
  return 'none';
}

/** 作品の自分用メタ情報を取得（なければ作成）。カタログ消失に備えてスナップショットも保存する */
async function upsertState(w: WorkView | string, patch: Partial<WorkState>) {
  const id = typeof w === 'string' ? w : w.id;
  const cur = await db.workStates.get(id);
  const snapshot =
    typeof w === 'string'
      ? cur?.snapshot ?? null
      : { work: stripView(w), events: w.events, organizerName: w.organizerName };
  const next: WorkState = {
    id,
    status: 'none',
    favorite: false,
    tagIds: [],
    ...cur,
    ...patch,
    snapshot,
    deleted: false,
    updatedAt: now(),
  };
  await db.workStates.put(next);
  return next;
}

function stripView(w: WorkView): Work {
  const { organizerName, events, state, review, participations, kv, firstDate, lastDate, years, missingFromCatalog, ...rest } = w;
  return rest;
}

export const setStatus = (w: WorkView, status: WatchStatus) => upsertState(w, { status });
export const toggleFavorite = (w: WorkView) => upsertState(w, { favorite: !w.state?.favorite });
export const setWorkTags = (w: WorkView, tagIds: string[]) => upsertState(w, { tagIds });
export const setCustomKv = (w: WorkView, url: string | null, attachmentId: string | null = null) =>
  upsertState(w, { customKvUrl: url, customKvAttachmentId: attachmentId });
export const touchWork = (w: WorkView) => upsertState(w, {});

export async function saveParticipation(w: WorkView, p: Partial<Participation> & { id?: string }) {
  const cur = p.id ? await db.participations.get(p.id) : undefined;
  const rec: Participation = {
    workId: w.id,
    photoIds: [],
    createdAt: now(),
    ...cur,
    ...p,
    id: p.id || cur?.id || 'p_' + uid(),
    updatedAt: now(),
    deleted: false,
  } as Participation;
  await db.participations.put(rec);
  // 状態を自動更新（明示的に別の状態にしていない場合）
  const status = w.state?.status || 'none';
  if (!rec.planned && ['none', 'interested', 'planned'].includes(status)) await upsertState(w, { status: 'done' });
  else if (rec.planned && ['none', 'interested'].includes(status)) await upsertState(w, { status: 'planned' });
  else await touchWork(w);
  return rec;
}

export async function deleteParticipation(id: string) {
  const p = await db.participations.get(id);
  if (!p) return;
  await db.participations.put({ ...p, deleted: true, updatedAt: now() });
}

export async function saveReview(w: WorkView, patch: Partial<Review>) {
  const cur = await db.reviews.get(w.id);
  const rec: Review = {
    id: w.id,
    workId: w.id,
    scores: {},
    spoiler: {},
    creator: {},
    createdAt: now(),
    ...cur,
    ...patch,
    updatedAt: now(),
    deleted: false,
  };
  if (patch.scores) rec.scores = { ...(cur?.scores || {}), ...patch.scores };
  if (patch.spoiler) rec.spoiler = { ...(cur?.spoiler || {}), ...patch.spoiler };
  if (patch.creator) rec.creator = { ...(cur?.creator || {}), ...patch.creator };
  // 未入力(NaN)の項目は削除
  for (const k of Object.keys(rec.scores)) if (rec.scores[k] == null || Number.isNaN(rec.scores[k])) delete rec.scores[k];
  await db.reviews.put(rec);
  await touchWork(w);
  return rec;
}

export async function clearScore(w: WorkView, criterionId: string) {
  const cur = await db.reviews.get(w.id);
  if (!cur) return;
  const scores = { ...cur.scores };
  delete scores[criterionId];
  await db.reviews.put({ ...cur, scores, updatedAt: now() });
}

// ---- 作品の手動追加・編集
export async function addUserWork(input: Partial<Work> & { title: string }, event?: Partial<CatalogEvent>) {
  const id = 'u_' + uid(12);
  const w = { ...asUserWork({ ...input, id }), updatedAt: now() };
  await db.userWorks.put(w);
  if (event && (event.startDate || event.venue || event.pref)) {
    await db.userEvents.put({
      id: 'ue_' + uid(12), workId: id, area: event.area || '', sourceIds: [], lastVerified: '', ...event, origin: 'user', updatedAt: now(),
    } as CatalogEvent & { updatedAt: number });
  }
  await log('work', `作品を手動追加しました: ${input.title}`);
  return id;
}

export async function updateUserWork(id: string, patch: Partial<Work>) {
  const cur = await db.userWorks.get(id);
  if (!cur) return;
  await db.userWorks.put({ ...cur, ...patch, updatedAt: now() });
}

export async function addUserEvent(workId: string, e: Partial<CatalogEvent>) {
  await db.userEvents.put({ id: 'ue_' + uid(12), workId, area: '', sourceIds: [], lastVerified: '', ...e, origin: 'user', updatedAt: now() } as any);
}
export async function deleteUserEvent(id: string) {
  const e = await db.userEvents.get(id);
  if (e) await db.userEvents.put({ ...e, deleted: true, updatedAt: now() });
}

export async function deleteUserWork(id: string) {
  const w = await db.userWorks.get(id);
  if (w) await db.userWorks.put({ ...w, deleted: true, updatedAt: now() });
}

// ---- 添付
export async function addAttachment(a: Omit<Attachment, 'id' | 'createdAt' | 'updatedAt'>) {
  const rec: Attachment = { ...a, id: 'a_' + uid(), createdAt: now(), updatedAt: now() };
  await db.attachments.put(rec);
  return rec;
}
export async function deleteAttachment(id: string) {
  const a = await db.attachments.get(id);
  if (a) await db.attachments.put({ ...a, deleted: true, updatedAt: now() });
}

// ---- タグ・評価項目
export async function saveTag(t: Partial<Tag> & { name: string }) {
  const all = await db.tags.toArray();
  const rec: Tag = { spoiler: false, order: all.length, ...((t.id && (await db.tags.get(t.id))) || {}), ...t, id: t.id || 't_' + uid(8), updatedAt: now(), deleted: false };
  await db.tags.put(rec);
  return rec;
}
export async function deleteTag(id: string) {
  const t = await db.tags.get(id);
  if (t) await db.tags.put({ ...t, deleted: true, updatedAt: now() });
}
export async function saveCriterion(c: Partial<Criterion> & { name: string }) {
  const all = await db.criteria.toArray();
  const rec: Criterion = {
    group: 'custom', order: all.length, enabled: true,
    ...((c.id && (await db.criteria.get(c.id))) || {}), ...c, id: c.id || 'c_' + uid(8), updatedAt: now(), deleted: false,
  };
  await db.criteria.put(rec);
  return rec;
}
export async function reorder<T extends { id: string; order: number }>(table: 'criteria' | 'tags', items: T[]) {
  await db.transaction('rw', db[table], async () => {
    for (const [i, it] of items.entries()) await (db[table] as any).update(it.id, { order: i, updatedAt: now() });
  });
}
export async function deleteCriterion(id: string) {
  const c = await db.criteria.get(id);
  if (c) await db.criteria.put({ ...c, deleted: true, updatedAt: now() });
}

// ---- アイデアカード
export async function saveIdeaCard(c: Partial<IdeaCard> & { title: string }) {
  const cur = c.id ? await db.ideaCards.get(c.id) : undefined;
  const rec: IdeaCard = { body: '', workIds: [], tagIds: [], spoiler: true, createdAt: now(), ...cur, ...c, id: c.id || 'i_' + uid(), updatedAt: now(), deleted: false };
  await db.ideaCards.put(rec);
  return rec;
}
export async function deleteIdeaCard(id: string) {
  const c = await db.ideaCards.get(id);
  if (c) await db.ideaCards.put({ ...c, deleted: true, updatedAt: now() });
}

// ---- マイベストランキング
export async function saveRanking(r: Partial<MyRanking> & { name: string }) {
  const cur = r.id ? await db.rankings.get(r.id) : undefined;
  const rec: MyRanking = { workIds: [], createdAt: now(), ...cur, ...r, id: r.id || 'r_' + uid(), updatedAt: now(), deleted: false };
  await db.rankings.put(rec);
  return rec;
}
export async function deleteRanking(id: string) {
  const r = await db.rankings.get(id);
  if (r) await db.rankings.put({ ...r, deleted: true, updatedAt: now() });
}
