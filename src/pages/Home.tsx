import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useData } from '../lib/store';
import { effectiveStatus } from '../lib/actions';
import { doneParts } from '../lib/stats';
import { addDays, eventPhase, fmtDate, fmtPeriod, todayISO } from '../lib/util';
import { Empty, WorkCard, WorkRow } from '../components/ui';
import type { WorkView } from '../lib/types';

function Shelf({ title, works, more, sub, empty }: { title: string; works: WorkView[]; more?: string; sub?: (w: WorkView) => string; empty?: string }) {
  if (!works.length && !empty) return null;
  return (
    <section className="section">
      <div className="section-head">
        <h2>{title}</h2>
        {more && <Link to={more} className="sub">すべて見る ›</Link>}
      </div>
      {works.length ? (
        <div className="hscroll">{works.map((w) => <WorkCard key={w.id} w={w} sub={sub?.(w)} />)}</div>
      ) : (
        <Empty>{empty}</Empty>
      )}
    </section>
  );
}

export default function Home() {
  const { works, catalogDiff, catalog, catalogFromCache } = useData();
  const nav = useNavigate();
  const today = todayISO();
  const year = Number(today.slice(0, 4));

  const d = useMemo(() => {
    const done = works.filter((w) => doneParts(w).length).sort((a, b) => (b.lastDate || '').localeCompare(a.lastDate || ''));
    const plannedParts = works
      .flatMap((w) => w.participations.filter((p) => p.planned || (p.date && p.date >= today && !p.result)).map((p) => ({ w, p })))
      .sort((a, b) => (a.p.date || '9').localeCompare(b.p.date || '9'));
    const plannedStatus = works.filter((w) => effectiveStatus(w) === 'planned' && !plannedParts.some((x) => x.w.id === w.id));
    const interested = works
      .filter((w) => ['interested', 'again'].includes(effectiveStatus(w)))
      .filter((w) => w.events.some((e) => eventPhase(e.startDate, e.endDate, today, e.ongoing) !== 'ended'))
      .sort((a, b) => (endOf(a) || '9').localeCompare(endOf(b) || '9'));
    const top = works.filter((w) => w.review?.overall != null).sort((a, b) => (b.review!.overall! - a.review!.overall!)).slice(0, 15);
    // 一度に大量に追加されたとき（一括の取り込み）は「最近追加」にしない（開催が近い公演だけを出す）
    const addedIds = new Set(catalogDiff && catalogDiff.added.length <= 100 ? catalogDiff.added.map((x) => x.id) : []);
    const userAdded = works.filter((w) => w.origin === 'user').sort((a, b) => b.id.localeCompare(a.id));
    const newcomers = [
      ...works.filter((w) => addedIds.has(w.id)),
      ...userAdded,
      ...works
        .filter((w) => !addedIds.has(w.id) && w.origin !== 'user' && effectiveStatus(w) === 'none')
        .filter((w) => w.events.some((e) => e.startDate && e.startDate >= addDays(today, -30) && e.startDate <= addDays(today, 60)))
        .sort((a, b) => startOf(b).localeCompare(startOf(a))),
    ].slice(0, 20);
    const thisYear = done.filter((w) => w.years.includes(year));
    const yParts = done.flatMap((w) => doneParts(w)).filter((p) => p.date?.startsWith(String(year)));
    const judged = yParts.filter((p) => p.result === 'success' || p.result === 'fail');
    return { done, plannedParts, plannedStatus, interested, top, newcomers, thisYear, yParts, judged, succ: judged.filter((p) => p.result === 'success').length };
  }, [works, catalogDiff, today, year]);

  return (
    <div>
      <div className="page-head">
        <h1>NAZO<span style={{ color: 'var(--accent)' }}>LOG</span></h1>
        <button className="btn sm" onClick={() => nav('/library')}>⌕ 検索</button>
      </div>

      {catalogDiff && (catalogDiff.added.length > 0 || catalogDiff.eventsChanged.length > 0) && (
        <div className="banner" style={{ marginBottom: 10 }}>
          <span className="grow">公演カタログが更新されました（新規{catalogDiff.added.length}件・開催追加{catalogDiff.eventsAdded.length}件・変更{catalogDiff.eventsChanged.length}件）</span>
          <Link className="btn sm" to="/data">確認</Link>
        </div>
      )}
      {catalogFromCache && <div className="banner" style={{ marginBottom: 10 }}>オフライン：保存済みのカタログ（{catalog?.version}）を表示中</div>}

      <div className="stat-tiles">
        <div className="tile"><div className="v">{d.yParts.length}</div><div className="l">{year}年の参加</div></div>
        <div className="tile"><div className="v">{d.judged.length ? Math.round((d.succ / d.judged.length) * 100) + '%' : '—'}</div><div className="l">成功率（{d.succ}/{d.judged.length}）</div></div>
        <div className="tile hide-sm"><div className="v">{d.done.length}</div><div className="l">参加済み作品（累計）</div></div>
        <div className="tile hide-sm"><div className="v">{works.length}</div><div className="l">登録公演</div></div>
      </div>

      {(d.plannedParts.length > 0 || d.plannedStatus.length > 0) && (
        <section className="section">
          <div className="section-head"><h2>参加予定</h2><Link to="/calendar" className="sub">カレンダー ›</Link></div>
          <div className="list">
            {d.plannedParts.slice(0, 6).map(({ w, p }) => (
              <WorkRow key={p.id} w={w} sub={`${p.date ? fmtDate(p.date) + (p.time ? ' ' + p.time : '') : '日時未定'}${p.venue ? ' · ' + p.venue : ''}`} right={<span className="badge planned">予定</span>} />
            ))}
            {d.plannedStatus.slice(0, 6).map((w) => <WorkRow key={w.id} w={w} right={<span className="badge planned">予定</span>} />)}
          </div>
        </section>
      )}

      <Shelf title="最近参加した公演" works={d.done.slice(0, 20)} more="/library?status=done" sub={(w) => fmtDate(w.lastDate)} empty="まだ記録がありません。公演が終わったら下の ＋ から数十秒で記録できます。" />
      <Shelf title="気になる（開催中・予定）" works={d.interested.slice(0, 20)} more="/library?status=interested" sub={(w) => { const e = w.events.find((e) => eventPhase(e.startDate, e.endDate, today, e.ongoing) !== 'ended'); return e ? fmtPeriod(e.startDate, e.endDate, e.ongoing) : ''; }} />
      <Shelf title="高評価の公演" works={d.top} more="/rankings" sub={(w) => `★ ${w.review?.overall?.toFixed(1)} · ${w.organizerName}`} />
      <Shelf title="最近追加・開催が近い公演" works={d.newcomers} more="/library?sort=start" sub={(w) => { const e = w.events[w.events.length - 1]; return e ? `${e.pref || ''} ${fmtPeriod(e.startDate, e.endDate, e.ongoing)}` : w.organizerName; }} />

      <section className="section">
        <div className="row wrap">
          <Link className="btn" to="/new">✚ 公演を手動追加</Link>
          <Link className="btn" to="/notes">💡 制作ノート</Link>
          <Link className="btn" to="/stats">📊 統計</Link>
          <Link className="btn" to="/data">💾 バックアップ</Link>
        </div>
      </section>
    </div>
  );
}

const startOf = (w: WorkView) => w.events.map((e) => e.startDate || '').sort().reverse()[0] || '';
const endOf = (w: WorkView) => w.events.map((e) => e.endDate || '').filter(Boolean).sort()[0] || '';
