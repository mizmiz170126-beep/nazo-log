import { useMemo, useState } from 'react';
import { useData } from '../lib/store';
import { effectiveStatus } from '../lib/actions';
import { hashHue, isoOf, todayISO } from '../lib/util';
import { WorkRow } from '../components/ui';
import type { WorkView } from '../lib/types';

export default function CalendarPage() {
  const { works } = useData();
  const today = todayISO();
  const [ym, setYm] = useState(() => today.slice(0, 7));
  const [sel, setSel] = useState(today);
  const [show, setShow] = useState({ done: true, planned: true, watch: true });
  const [y, m] = ym.split('-').map(Number);

  const days = useMemo(() => {
    const first = new Date(y, m - 1, 1);
    const start = new Date(y, m - 1, 1 - first.getDay());
    return Array.from({ length: 42 }, (_, i) => isoOf(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)));
  }, [y, m]);

  const watched = useMemo(() => works.filter((w) => ['interested', 'planned', 'again'].includes(effectiveStatus(w))), [works]);
  const parts = useMemo(() => works.flatMap((w) => w.participations.filter((p) => p.date).map((p) => ({ w, p }))), [works]);

  const at = (d: string) => {
    const done = show.done ? parts.filter(({ p }) => p.date === d && !p.planned) : [];
    const planned = show.planned ? parts.filter(({ p }) => p.date === d && p.planned) : [];
    const periods: WorkView[] = show.watch ? watched.filter((w) => w.events.some((e) => e.startDate && e.startDate <= d && (e.endDate || e.startDate) >= d)) : [];
    return { done, planned, periods };
  };
  const move = (n: number) => {
    const d = new Date(y, m - 1 + n, 1);
    setYm(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  const s = at(sel);
  // 気になる公演のうち、選択月に終了するもの
  const endingThisMonth = watched.filter((w) => w.events.some((e) => e.endDate?.startsWith(ym) && e.endDate >= today));

  return (
    <div>
      <div className="page-head">
        <h1>{y}年{m}月</h1>
        <button className="btn sm icon" onClick={() => move(-1)} aria-label="前月">‹</button>
        <button className="btn sm" onClick={() => { setYm(today.slice(0, 7)); setSel(today); }}>今日</button>
        <button className="btn sm icon" onClick={() => move(1)} aria-label="翌月">›</button>
      </div>
      <div className="chips" style={{ marginBottom: 8 }}>
        <button className={`chip ${show.done ? 'on' : ''}`} onClick={() => setShow({ ...show, done: !show.done })}><span className="dot" style={{ width: 8, height: 8, borderRadius: 4, background: 'var(--ok)', display: 'inline-block' }} /> 参加した</button>
        <button className={`chip ${show.planned ? 'on' : ''}`} onClick={() => setShow({ ...show, planned: !show.planned })}><span style={{ width: 8, height: 8, borderRadius: 4, background: 'var(--info)', display: 'inline-block' }} /> 参加予定</button>
        <button className={`chip ${show.watch ? 'on' : ''}`} onClick={() => setShow({ ...show, watch: !show.watch })}>▬ 気になる・予定の開催期間</button>
      </div>
      <div className="cal">
        {['日', '月', '火', '水', '木', '金', '土'].map((d) => <div key={d} className="dow">{d}</div>)}
        {days.map((d) => {
          const x = at(d);
          return (
            <div key={d} className={`day ${d.slice(0, 7) !== ym ? 'out' : ''} ${d === today ? 'today' : ''} ${d === sel ? 'sel' : ''}`} onClick={() => setSel(d)}>
              <div className="n">{Number(d.slice(8))}</div>
              <div className="dots">
                {x.done.map(({ p }) => <i key={p.id} className="dot" style={{ background: 'var(--ok)' }} />)}
                {x.planned.map(({ p }) => <i key={p.id} className="dot" style={{ background: 'var(--info)' }} />)}
              </div>
              <div className="bars">{x.periods.slice(0, 4).map((w) => <i key={w.id} style={{ background: `hsl(${hashHue(w.id)} 60% 60%)` }} />)}</div>
            </div>
          );
        })}
      </div>
      <section className="section">
        <h2 style={{ marginBottom: 8 }}>{Number(sel.slice(5, 7))}月{Number(sel.slice(8))}日</h2>
        <div className="list">
          {s.done.map(({ w, p }) => <WorkRow key={p.id} w={w} sub={`参加 ${p.time || ''} ${p.venue || ''}`} />)}
          {s.planned.map(({ w, p }) => <WorkRow key={p.id} w={w} sub={`参加予定 ${p.time || ''} ${p.venue || ''}`} right={<span className="badge planned">予定</span>} />)}
          {s.periods.map((w) => <WorkRow key={w.id} w={w} />)}
          {!s.done.length && !s.planned.length && !s.periods.length && <div className="sub">この日の予定・記録はありません</div>}
        </div>
      </section>
      {endingThisMonth.length > 0 && (
        <section className="section">
          <h2 style={{ marginBottom: 8 }}>今月終了する「気になる」公演</h2>
          <div className="list">{endingThisMonth.map((w) => <WorkRow key={w.id} w={w} />)}</div>
        </section>
      )}
    </div>
  );
}
