import { useMemo, useState } from 'react';
import { useData } from '../lib/store';
import { computeStats } from '../lib/stats';
import { Empty } from '../components/ui';
import { yen } from '../lib/util';

function HBars({ rows, unit = '' }: { rows: [string, number][]; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div>
      {rows.map(([k, v]) => (
        <div key={k} className="hbar">
          <span className="lab">{k}</span>
          <div className="bar"><i style={{ width: `${(v / max) * 100}%` }} /></div>
          <b>{v}{unit}</b>
        </div>
      ))}
    </div>
  );
}

export default function Stats() {
  const { works, criteria } = useData();
  const years = useMemo(() => [...new Set(works.flatMap((w) => w.years))].sort((a, b) => b - a), [works]);
  const [year, setYear] = useState<number | undefined>(undefined);
  const s = useMemo(() => computeStats(works, criteria, year), [works, criteria, year]);
  const months = useMemo(() => {
    if (!year) return s.monthly.filter(([m]) => m !== '日付なし').slice(-12);
    return Array.from({ length: 12 }, (_, i) => {
      const k = `${year}-${String(i + 1).padStart(2, '0')}`;
      return [k, s.monthly.find(([m]) => m === k)?.[1] || 0] as [string, number];
    });
  }, [s, year]);
  const mmax = Math.max(1, ...months.map((m) => m[1]));
  const dmax = Math.max(1, ...s.dist.map((d) => d.count));

  return (
    <div>
      <div className="page-head"><h1>統計</h1></div>
      <div className="chips" style={{ marginBottom: 12 }}>
        <button className={`chip ${!year ? 'on' : ''}`} onClick={() => setYear(undefined)}>全期間</button>
        {years.map((y) => <button key={y} className={`chip ${year === y ? 'on' : ''}`} onClick={() => setYear(y)}>{y}年</button>)}
      </div>
      {!s.total && !s.ratedCount ? <Empty>参加記録をつけると統計が表示されます</Empty> : (
        <>
          <div className="stat-tiles">
            <div className="tile"><div className="v">{s.total}</div><div className="l">参加回数（{s.uniqueWorks}作品）</div></div>
            <div className="tile"><div className="v">{s.successRate == null ? '—' : Math.round(s.successRate * 100) + '%'}</div><div className="l">成功率（{s.success}/{s.judged}）</div></div>
            <div className="tile"><div className="v">{s.avgOverall != null ? s.avgOverall.toFixed(1) : '—'}</div><div className="l">平均総合評価（{s.ratedCount}件）</div></div>
            <div className="tile"><div className="v" style={{ fontSize: '1.2rem' }}>{yen(s.totalSpend) || '—'}</div><div className="l">支出合計（記録分）</div></div>
          </div>

          <section className="section card">
            <h3>月別参加数</h3>
            <div className="vbars">{months.map(([m, v]) => <div key={m} className="col"><b>{v || ''}</b><i style={{ height: `${(v / mmax) * 100}%` }} /></div>)}</div>
            <div className="vlabels">{months.map(([m]) => <span key={m}>{Number(m.slice(5))}月</span>)}</div>
          </section>

          <section className="section card">
            <h3>総合評価の分布</h3>
            <div className="vbars">{s.dist.map((d) => <div key={d.bucket} className="col"><b>{d.count || ''}</b><i style={{ height: `${(d.count / dmax) * 100}%` }} /></div>)}</div>
            <div className="vlabels">{s.dist.map((d) => <span key={d.bucket}>{d.bucket}</span>)}</div>
          </section>

          <div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
            <section className="card"><h3 style={{ marginBottom: 6 }}>地域別（都道府県）</h3>{s.area.length ? <HBars rows={s.area} unit="回" /> : <div className="sub">—</div>}</section>
            <section className="card"><h3 style={{ marginBottom: 6 }}>公演形式別</h3>{s.format.length ? <HBars rows={s.format} unit="回" /> : <div className="sub">—</div>}</section>
          </div>

          <section className="section card">
            <h3 style={{ marginBottom: 4 }}>制作団体別の評価</h3>
            <div className="sub" style={{ marginBottom: 6 }}>件数の少ない団体を過大評価しないよう、平均点と評価件数を併記し「補正平均」順に並べています。</div>
            {s.byOrg.length ? s.byOrg.map((g) => (
              <div key={g.name} className="hbar">
                <span className="lab">{g.name}</span>
                <div className="bar"><i style={{ width: `${g.avg * 10}%` }} /></div>
                <span><b>{g.avg.toFixed(1)}</b> <span className="sub">n={g.count}・補正{g.bayes.toFixed(1)}</span></span>
              </div>
            )) : <div className="sub">評価済みの公演がありません</div>}
          </section>

          <section className="section card">
            <h3 style={{ marginBottom: 6 }}>年間の支出額</h3>
            {s.spendByYear.length ? s.spendByYear.map(([y, v]) => <div key={y} className="row"><span className="grow">{y}</span><b>{yen(v)}</b></div>) : <div className="sub">参加記録に金額を入力すると集計されます</div>}
          </section>

          <section className="section card">
            <h3 style={{ marginBottom: 6 }}>評価項目ごとの平均</h3>
            {s.critAvg.filter((c) => c.n).map(({ c, n, avg }) => (
              <div key={c.id} className="hbar">
                <span className="lab">{c.name}</span>
                <div className="bar"><i style={{ width: `${(avg || 0) * 10}%`, background: c.neutral ? 'var(--info)' : undefined }} /></div>
                <span><b>{avg}</b> <span className="sub">n={n}</span></span>
              </div>
            ))}
            {!s.critAvg.some((c) => c.n) && <div className="sub">個別評価をつけると表示されます</div>}
          </section>
        </>
      )}
    </div>
  );
}
