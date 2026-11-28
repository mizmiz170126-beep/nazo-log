import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useData } from '../lib/store';
import { effectiveStatus } from '../lib/actions';
import { searchKey } from '../lib/normalize';
import { FORMATS, STATUS_LABEL, STATUS_ORDER, type WatchStatus, type WorkView } from '../lib/types';
import { Empty, Sheet, WorkCard, WorkRow } from '../components/ui';
import { eventPhase, fmtPeriod, todayISO } from '../lib/util';

interface Filters {
  q: string;
  status: WatchStatus[];
  formats: string[];
  org: string;
  area: string;
  pref: string;
  year: string;
  from: string;
  to: string;
  phase: string;
  minOverall: string;
  crit: string;
  minCrit: string;
  tags: string[];
  fav: boolean;
  result: '' | 'success' | 'fail';
  origin: '' | 'catalog' | 'user';
  includeHome: boolean;
}
const EMPTY: Filters = { q: '', status: [], formats: [], org: '', area: '', pref: '', year: '', from: '', to: '', phase: '', minOverall: '', crit: '', minCrit: '', tags: [], fav: false, result: '', origin: '', includeHome: true };

type SortKey = 'recent' | 'overall' | 'crit' | 'start' | 'end' | 'title' | 'count';
const SORTS: [SortKey, string][] = [['recent', '参加日が新しい'], ['overall', '総合評価が高い'], ['crit', '個別評価が高い'], ['start', '開催開始が新しい'], ['end', '終了が近い'], ['title', '公演名'], ['count', '参加回数']];

const HOME_FORMATS = ['持ち帰り謎', 'オンライン謎解き', '書籍型謎解き'];

export default function Library() {
  const { works, criteria, tags, organizers } = useData();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [f, setF] = useState<Filters>(() => {
    const saved = sessionStorage.getItem('lib.filters');
    const base = saved ? { ...EMPTY, ...JSON.parse(saved) } : EMPTY;
    const st = params.get('status') as WatchStatus | null;
    return st ? { ...EMPTY, status: [st] } : base;
  });
  const [sort, setSort] = useState<SortKey>(() => (params.get('sort') as SortKey) || (sessionStorage.getItem('lib.sort') as SortKey) || 'recent');
  const [view, setView] = useState<'grid' | 'list'>(() => (localStorage.getItem('lib.view') as any) || 'grid');
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(60);
  const sentinel = useRef<HTMLDivElement>(null);
  const today = todayISO();

  useEffect(() => { sessionStorage.setItem('lib.filters', JSON.stringify(f)); setLimit(60); }, [f]);
  useEffect(() => { sessionStorage.setItem('lib.sort', sort); }, [sort]);
  useEffect(() => { localStorage.setItem('lib.view', view); }, [view]);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es[0].isIntersecting && setLimit((l) => l + 60), { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  });

  const prefs = useMemo(() => [...new Set(works.flatMap((w) => w.events.map((e) => e.pref).filter(Boolean) as string[]))].sort(), [works]);
  const orgs = useMemo(() => [...new Set(works.map((w) => w.organizerName))].sort((a, b) => a.localeCompare(b, 'ja')), [works, organizers]);
  const years = useMemo(() => [...new Set(works.flatMap((w) => [...w.years, ...w.events.flatMap((e) => [e.startDate, e.endDate]).filter(Boolean).map((d) => Number(d!.slice(0, 4)))]))].sort((a, b) => b - a), [works]);

  const list = useMemo(() => {
    const k = searchKey(f.q);
    const out = works.filter((w) => {
      if (k) {
        const hay = [w.title, w.fullTitle, ...w.aliases, w.organizerName, w.series, w.producer, ...w.events.map((e) => e.venue)].map(searchKey).join('|');
        if (!hay.includes(k)) return false;
      }
      if (!f.includeHome && HOME_FORMATS.includes(w.format)) return false;
      const st = effectiveStatus(w);
      if (f.status.length && !f.status.includes(st)) return false;
      if (f.formats.length && !f.formats.includes(w.format)) return false;
      if (f.org && w.organizerName !== f.org) return false;
      if (f.area && !w.events.some((e) => e.area === f.area)) return false;
      if (f.pref && !w.events.some((e) => e.pref === f.pref) && !w.participations.some((p) => p.venue?.includes(f.pref.replace(/[都府県]$/, '')))) return false;
      if (f.year) {
        const y = f.year;
        const inEvents = w.events.some((e) => (e.startDate || '0000') <= `${y}-12-31` && (e.endDate || e.startDate || '9999') >= `${y}-01-01`);
        if (!w.years.includes(Number(y)) && !inEvents) return false;
      }
      if (f.from || f.to) {
        const a = f.from || '0000-00-00', b = f.to || '9999-12-31';
        const hit = w.events.some((e) => (e.startDate || '0000') <= b && (e.endDate || e.startDate || '9999') >= a) || w.participations.some((p) => p.date && p.date >= a && p.date <= b);
        if (!hit) return false;
      }
      if (f.phase && !w.events.some((e) => eventPhase(e.startDate, e.endDate, today, e.ongoing) === f.phase)) return false;
      if (f.minOverall && !((w.review?.overall ?? -1) >= Number(f.minOverall))) return false;
      if (f.crit && f.minCrit && !((w.review?.scores?.[f.crit] ?? -1) >= Number(f.minCrit))) return false;
      if (f.tags.length && !f.tags.every((t) => w.state?.tagIds?.includes(t))) return false;
      if (f.fav && !w.state?.favorite) return false;
      if (f.result && !w.participations.some((p) => p.result === f.result)) return false;
      if (f.origin && (w.origin || 'catalog') !== f.origin) return false;
      return true;
    });
    const by: Record<SortKey, (a: WorkView, b: WorkView) => number> = {
      recent: (a, b) => (b.lastDate || '').localeCompare(a.lastDate || '') || relevance(a, today).localeCompare(relevance(b, today)),
      overall: (a, b) => (b.review?.overall ?? -1) - (a.review?.overall ?? -1),
      crit: (a, b) => (b.review?.scores?.[f.crit || 'c_big'] ?? -1) - (a.review?.scores?.[f.crit || 'c_big'] ?? -1),
      start: (a, b) => latestStart(b).localeCompare(latestStart(a)),
      end: (a, b) => nearestEnd(a, today).localeCompare(nearestEnd(b, today)),
      title: (a, b) => a.title.localeCompare(b.title, 'ja'),
      count: (a, b) => b.participations.length - a.participations.length,
    };
    return out.sort(by[sort]);
  }, [works, f, sort, today]);

  const active = Object.entries(f).filter(([k, v]) => k !== 'q' && k !== 'includeHome' && (Array.isArray(v) ? v.length : v)).length + (f.includeHome ? 0 : 1);
  const toggle = <K extends 'status' | 'formats' | 'tags'>(key: K, v: string) => setF((s) => ({ ...s, [key]: (s[key] as string[]).includes(v) ? (s[key] as string[]).filter((x) => x !== v) : [...(s[key] as string[]), v] }));

  return (
    <div>
      <div className="page-head">
        <h1>ライブラリ</h1>
        <div className="seg">
          <button className={view === 'grid' ? 'on' : ''} onClick={() => setView('grid')} aria-label="カード表示">▦</button>
          <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')} aria-label="リスト表示">☰</button>
        </div>
      </div>
      <div className="row" style={{ marginBottom: 10 }}>
        <div className="search-wrap grow">
          <input type="search" placeholder="公演名・団体・会場で検索" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        </div>
        <button className="btn" onClick={() => setOpen(true)}>絞り込み{active ? ` (${active})` : ''}</button>
      </div>
      <div className="chips" style={{ marginBottom: 12 }}>
        {(['done', 'planned', 'interested', 'again'] as WatchStatus[]).map((s) => (
          <button key={s} className={`chip ${f.status.includes(s) ? 'on' : ''}`} onClick={() => toggle('status', s)}>{STATUS_LABEL[s]}</button>
        ))}
        <button className={`chip ${f.fav ? 'on' : ''}`} onClick={() => setF({ ...f, fav: !f.fav })}>★ お気に入り</button>
        <button className={`chip ${f.phase === 'running' ? 'on' : ''}`} onClick={() => setF({ ...f, phase: f.phase === 'running' ? '' : 'running' })}>開催中</button>
        <button className={`chip ${f.area === '関西' ? 'on' : ''}`} onClick={() => setF({ ...f, area: f.area === '関西' ? '' : '関西' })}>関西</button>
        <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} style={{ width: 'auto', height: 32, padding: '0 10px', borderRadius: 999, fontSize: 13 }}>
          {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <div className="row sub" style={{ marginBottom: 10 }}>
        <span className="grow">{list.length}件</span>
        {active > 0 && <button className="btn sm ghost" onClick={() => setF({ ...EMPTY, q: f.q })}>条件をクリア</button>}
        <button className="btn sm" onClick={() => nav('/new')}>✚ 手動追加</button>
      </div>

      {!list.length ? (
        <Empty>該当する公演がありません。<br />見つからない公演は「✚ 手動追加」から登録できます。</Empty>
      ) : view === 'grid' ? (
        <div className="kv-grid">{list.slice(0, limit).map((w) => <WorkCard key={w.id} w={w} sub={cardSub(w, sort, today)} />)}</div>
      ) : (
        <div className="list">{list.slice(0, limit).map((w) => <WorkRow key={w.id} w={w} />)}</div>
      )}
      <div ref={sentinel} style={{ height: 1 }} />

      <Sheet open={open} onClose={() => setOpen(false)} title="絞り込み・並べ替え" actions={<button className="btn sm ghost" onClick={() => setF({ ...EMPTY, q: f.q })}>クリア</button>}>
        <div className="filter-panel">
          <div>
            <div className="sub">参加状態</div>
            <div className="chips wrap">{STATUS_ORDER.map((s) => <button key={s} className={`chip ${f.status.includes(s) ? 'on' : ''}`} onClick={() => toggle('status', s)}>{STATUS_LABEL[s]}</button>)}</div>
          </div>
          <div>
            <div className="sub">公演形式</div>
            <div className="chips wrap">{FORMATS.map((x) => <button key={x} className={`chip ${f.formats.includes(x) ? 'on' : ''}`} onClick={() => toggle('formats', x)}>{x}</button>)}</div>
            <label className="check" style={{ marginTop: 6 }}><input type="checkbox" checked={f.includeHome} onChange={(e) => setF({ ...f, includeHome: e.target.checked })} />持ち帰り・オンライン・書籍型も表示</label>
          </div>
          <div className="grid2">
            <label className="field"><span>制作団体</span>
              <select value={f.org} onChange={(e) => setF({ ...f, org: e.target.value })}><option value="">すべて</option>{orgs.map((o) => <option key={o}>{o}</option>)}</select>
            </label>
            <label className="field"><span>地域</span>
              <select value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })}><option value="">すべて</option>{['関西', '東海', '関東', 'その他地域', '全国・複数'].map((o) => <option key={o}>{o}</option>)}</select>
            </label>
            <label className="field"><span>都道府県</span>
              <select value={f.pref} onChange={(e) => setF({ ...f, pref: e.target.value })}><option value="">すべて</option>{prefs.map((o) => <option key={o}>{o}</option>)}</select>
            </label>
            <label className="field"><span>年（開催 or 参加）</span>
              <select value={f.year} onChange={(e) => setF({ ...f, year: e.target.value })}><option value="">すべて</option>{years.map((o) => <option key={o}>{o}</option>)}</select>
            </label>
            <label className="field"><span>期間（から）</span><input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
            <label className="field"><span>期間（まで）</span><input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
            <label className="field"><span>開催状況</span>
              <select value={f.phase} onChange={(e) => setF({ ...f, phase: e.target.value })}><option value="">すべて</option><option value="running">開催中</option><option value="upcoming">開催予定</option><option value="ended">終了</option><option value="unknown">期間未確認</option></select>
            </label>
            <label className="field"><span>成功・失敗</span>
              <select value={f.result} onChange={(e) => setF({ ...f, result: e.target.value as any })}><option value="">すべて</option><option value="success">成功あり</option><option value="fail">失敗あり</option></select>
            </label>
            <label className="field"><span>総合評価（以上）</span>
              <select value={f.minOverall} onChange={(e) => setF({ ...f, minOverall: e.target.value })}><option value="">指定なし</option>{[9, 8, 7, 6, 5].map((n) => <option key={n} value={n}>{n}.0以上</option>)}</select>
            </label>
            <label className="field"><span>登録元</span>
              <select value={f.origin} onChange={(e) => setF({ ...f, origin: e.target.value as any })}><option value="">すべて</option><option value="catalog">カタログ</option><option value="user">手動追加</option></select>
            </label>
            <label className="field"><span>個別評価の項目</span>
              <select value={f.crit} onChange={(e) => setF({ ...f, crit: e.target.value })}><option value="">指定なし</option>{criteria.filter((c) => c.enabled).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </label>
            <label className="field"><span>個別評価（以上）</span>
              <select value={f.minCrit} disabled={!f.crit} onChange={(e) => setF({ ...f, minCrit: e.target.value })}><option value="">指定なし</option>{[9, 8, 7, 6, 5].map((n) => <option key={n} value={n}>{n}以上</option>)}</select>
            </label>
          </div>
          <div>
            <div className="sub">タグ（すべて含む）</div>
            <div className="chips wrap">{tags.map((t) => <button key={t.id} className={`chip ${f.tags.includes(t.id) ? 'on' : ''} ${t.spoiler ? 'spoil' : ''}`} onClick={() => toggle('tags', t.id)}>{t.name}</button>)}</div>
          </div>
          <label className="check"><input type="checkbox" checked={f.fav} onChange={(e) => setF({ ...f, fav: e.target.checked })} />お気に入りのみ</label>
          <label className="field"><span>並べ替え</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
          <button className="btn primary block" onClick={() => setOpen(false)}>{list.length}件を表示</button>
        </div>
      </Sheet>
    </div>
  );
}

/** 参加記録がない作品の並び：開催中（終了が近い順）→ 開催予定（開始が近い順）→ 終了（最近終わった順） */
function relevance(w: WorkView, today: string): string {
  let best = '9';
  for (const e of w.events) {
    const ph = eventPhase(e.startDate, e.endDate, today, e.ongoing);
    const k = ph === 'running' ? '0' + (e.endDate || '9999') : ph === 'upcoming' ? '1' + (e.startDate || '') : ph === 'ended' ? '2' + invert(e.endDate || '') : '3';
    if (k < best) best = k;
  }
  return best;
}
const invert = (d: string) => d.replace(/\d/g, (c) => String(9 - Number(c)));
const latestStart = (w: WorkView) => w.events.map((e) => e.startDate || '').sort().reverse()[0] || '';
const nearestEnd = (w: WorkView, today: string) => w.events.map((e) => e.endDate || '').filter((d) => d >= today).sort()[0] || '9999';
function cardSub(w: WorkView, sort: SortKey, today: string) {
  if (sort === 'start' || sort === 'end') {
    const e = w.events.find((e) => eventPhase(e.startDate, e.endDate, today, e.ongoing) !== 'ended') || w.events[w.events.length - 1];
    return e ? fmtPeriod(e.startDate, e.endDate, e.ongoing) : w.organizerName;
  }
  return w.organizerName;
}
