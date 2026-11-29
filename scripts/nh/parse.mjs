// ナゾヒロバの一覧ページ・詳細ページから、公演情報だけを取り出す（口コミ・投稿者情報は読まない／保存しない）
import { nuxtData } from './nuxt.mjs';

const plain = (s) => (s || '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/[ \t　]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

export function parseList(html) {
  const data = nuxtData(html);
  if (!data) return null;
  const key = Object.keys(data).find((k) => /^mysteries-prefecture-/.test(k));
  const v = key && data[key];
  if (!v || !Array.isArray(v.mysteries)) return { key: key || null, count: 0, items: [] };
  return {
    key,
    count: v.count ?? null,
    items: v.mysteries.map((m) => ({
      id: m.id, title: m.title, maker: m.maker ?? null, startDate: m.startDate ?? null, endDate: m.endDate ?? null,
      categories: m.categories ?? [], prefectures: m.prefectures ?? [], city: m.city ?? null, link: m.link ?? null,
      img: m.img ?? null, tags: m.tags ?? [], subscription: !!m.subscription,
    })),
  };
}

export function parseDetail(html, id) {
  const data = nuxtData(html);
  if (!data) return null;
  const m = data['mystery-' + id];
  if (!m || typeof m !== 'object') return null;
  const sess = data['mystery-sessions-' + id]?.sessions ?? [];
  const labels = data['mystery-labels-' + id]?.labels ?? [];
  const titleTag = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || null;
  let keywords = null, status = null, jsonldLocation = null;
  for (const mm of html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const d = JSON.parse(mm[1]);
      if (d['@type'] === 'Event') { keywords = d.keywords ?? null; status = d.eventStatus ?? null; jsonldLocation = d.location?.name ?? null; }
    } catch { /* 無視 */ }
  }
  return {
    id,
    title: m.title, link: m.link ?? null, img: m.img ?? null, maker: m.maker ?? null,
    startDate: m.startDate ?? null, endDate: m.endDate ?? null, place: m.place ?? null, city: m.city ?? null,
    prefectures: m.prefectures ?? [], categories: m.categories ?? [], tags: m.tags ?? [],
    price: m.price ?? null, maxPrice: m.maxPrice ?? null, minPeople: m.minPeople ?? null, maxPeople: m.maxPeople ?? null,
    duration: m.duration ?? null, minDuration: m.minDuration ?? null, subscription: !!m.subscription,
    content: plain(m.content).slice(0, 6000),
    shops: (m.escapeGameShops || []).map((s) => ({ id: s.id, name: s.name, maker: s.maker_name ?? null, address: s.address ?? null, website: s.website ?? null, start: s.start_date ?? null, end: s.end_date ?? null })),
    sessions: sess.map((s) => ({ id: s.id, start: s.start_date ?? null, end: s.end_date ?? null, shopId: s.shop_id ?? null, shop: s.shop_name ?? null, location: s.location_text ?? null, prefectures: s.prefectures ?? null, changes: s.changes ?? null, label: s.label ?? null, link: s.link ?? null, order: s.sort_order ?? null })),
    labels: labels.map((l) => ({ name: l.name, slug: l.slug, siblings: (l.siblings || []).map((x) => ({ id: x.id, title: x.title })) })),
    titleTag, keywords, status, jsonldLocation,
  };
}
