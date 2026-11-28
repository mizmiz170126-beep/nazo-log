import type { Criterion, WorkView } from './types';
import { round1 } from './util';

export const doneParts = (w: WorkView) => w.participations.filter((p) => !p.planned);

export interface RankRow {
  work: WorkView;
  score: number;
}

/** 総合評価 or 個別項目でのランキング（未評価は除外） */
export function rankBy(works: WorkView[], key: 'overall' | string, filter?: (w: WorkView) => boolean): RankRow[] {
  const rows: RankRow[] = [];
  for (const w of works) {
    if (filter && !filter(w)) continue;
    const r = w.review;
    const v = key === 'overall' ? r?.overall : r?.scores?.[key];
    if (v == null || Number.isNaN(v)) continue;
    rows.push({ work: w, score: v });
  }
  return rows.sort((a, b) => b.score - a.score || (b.work.lastDate || '').localeCompare(a.work.lastDate || ''));
}

export interface GroupRow {
  name: string;
  count: number;
  avg: number;
  /** 件数が少ない団体の過大評価を抑えたベイズ平均（全体平均に m 件分引き寄せる） */
  bayes: number;
  best?: WorkView;
}

export function groupAverages(works: WorkView[], keyOf: (w: WorkView) => string, m = 3): GroupRow[] {
  const rated = works.filter((w) => w.review?.overall != null);
  const global = rated.length ? rated.reduce((s, w) => s + (w.review!.overall as number), 0) / rated.length : 0;
  const g = new Map<string, WorkView[]>();
  for (const w of rated) {
    const k = keyOf(w);
    g.set(k, [...(g.get(k) || []), w]);
  }
  return [...g.entries()]
    .map(([name, ws]) => {
      const sum = ws.reduce((s, w) => s + (w.review!.overall as number), 0);
      const best = [...ws].sort((a, b) => (b.review!.overall as number) - (a.review!.overall as number))[0];
      return { name, count: ws.length, avg: round1(sum / ws.length), bayes: round1((sum + m * global) / (ws.length + m)), best };
    })
    .sort((a, b) => b.bayes - a.bayes || b.count - a.count);
}

export function computeStats(works: WorkView[], criteria: Criterion[], year?: number) {
  const parts = works.flatMap((w) => doneParts(w).map((p) => ({ p, w }))).filter(({ p }) => !year || p.date?.startsWith(String(year)));
  const total = parts.length;
  const uniqueWorks = new Set(parts.map((x) => x.w.id)).size;
  const judged = parts.filter(({ p }) => p.result === 'success' || p.result === 'fail');
  const success = judged.filter(({ p }) => p.result === 'success').length;
  const monthly = new Map<string, number>();
  const area = new Map<string, number>();
  const format = new Map<string, number>();
  const spendByYear = new Map<string, number>();
  for (const { p, w } of parts) {
    const m = p.date?.slice(0, 7) || '日付なし';
    monthly.set(m, (monthly.get(m) || 0) + 1);
    const ev = w.events.find((e) => e.id === p.eventId) || w.events[0];
    const a = ev?.pref || '未設定';
    area.set(a, (area.get(a) || 0) + 1);
    format.set(w.format, (format.get(w.format) || 0) + 1);
    if (p.price) {
      const y = p.date?.slice(0, 4) || '日付なし';
      spendByYear.set(y, (spendByYear.get(y) || 0) + p.price);
    }
  }
  const ratedWorks = works.filter((w) => w.review?.overall != null && (!year || w.years.includes(year)));
  const dist = Array.from({ length: 11 }, (_, i) => ({ bucket: i, count: 0 }));
  for (const w of ratedWorks) dist[Math.min(10, Math.floor(w.review!.overall as number))].count++;
  const avgOverall = ratedWorks.length ? round1(ratedWorks.reduce((s, w) => s + (w.review!.overall as number), 0) / ratedWorks.length) : null;
  const critAvg = criteria
    .filter((c) => c.enabled)
    .map((c) => {
      const vals = ratedWorks.map((w) => w.review?.scores?.[c.id]).filter((v): v is number => v != null);
      return { c, n: vals.length, avg: vals.length ? round1(vals.reduce((a, b) => a + b, 0) / vals.length) : null };
    });
  const filtered = year ? works.filter((w) => w.years.includes(year)) : works.filter((w) => doneParts(w).length);
  return {
    total, uniqueWorks, judged: judged.length, success, successRate: judged.length ? success / judged.length : null,
    monthly: [...monthly.entries()].sort((a, b) => a[0].localeCompare(b[0])),
    area: [...area.entries()].sort((a, b) => b[1] - a[1]),
    format: [...format.entries()].sort((a, b) => b[1] - a[1]),
    spendByYear: [...spendByYear.entries()].sort((a, b) => a[0].localeCompare(b[0])),
    totalSpend: [...spendByYear.values()].reduce((a, b) => a + b, 0),
    dist, avgOverall, ratedCount: ratedWorks.length, critAvg,
    byOrg: groupAverages(filtered, (w) => w.organizerName),
    byFormat: groupAverages(filtered, (w) => w.format),
  };
}
