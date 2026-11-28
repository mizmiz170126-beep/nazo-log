import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useData } from '../lib/store';
import { db } from '../lib/db';
import { deleteRanking, saveRanking } from '../lib/actions';
import { groupAverages, rankBy } from '../lib/stats';
import { Empty, Sheet, useToast, WorkRow } from '../components/ui';
import { WorkPicker } from '../components/widgets';
import type { MyRanking } from '../lib/types';

type Mode = 'score' | 'org' | 'format' | 'year' | 'mybest';
const LABELS: Record<string, string> = { c_big: '大謎', c_small: '小謎', c_story: 'ストーリー', c_surprise: '驚き', c_orig: '独創性', c_emotion: 'エモさ' };

export default function Rankings() {
  const { works, criteria } = useData();
  const [mode, setMode] = useState<Mode>(() => (sessionStorage.getItem('rank.mode') as Mode) || 'score');
  const [key, setKey] = useState('overall');
  const years = useMemo(() => [...new Set(works.flatMap((w) => w.years))].sort((a, b) => b - a), [works]);
  const [year, setYear] = useState<number>(() => years[0] || new Date().getFullYear());
  const go = (m: Mode) => { setMode(m); sessionStorage.setItem('rank.mode', m); };
  const shortcuts = criteria.filter((c) => c.enabled && (c.ranking || LABELS[c.id]));

  return (
    <div>
      <div className="page-head"><h1>ランキング</h1></div>
      <div className="chips" style={{ marginBottom: 12 }}>
        {([['score', '評価順'], ['year', '年間ベスト'], ['org', '制作団体別'], ['format', '公演形式別'], ['mybest', 'マイベスト']] as [Mode, string][]).map(([m, l]) => (
          <button key={m} className={`chip ${mode === m ? 'on' : ''}`} onClick={() => go(m)}>{l}</button>
        ))}
      </div>

      {mode === 'score' && (
        <>
          <div className="chips wrap" style={{ marginBottom: 10 }}>
            <button className={`chip ${key === 'overall' ? 'on' : ''}`} onClick={() => setKey('overall')}>総合</button>
            {shortcuts.map((c) => <button key={c.id} className={`chip ${key === c.id ? 'on' : ''}`} onClick={() => setKey(c.id)}>{LABELS[c.id] || c.name}</button>)}
            <select value={key} onChange={(e) => setKey(e.target.value)} style={{ width: 'auto', height: 32, padding: '0 10px', borderRadius: 999, fontSize: 13 }}>
              <option value="overall">総合評価</option>
              {criteria.filter((c) => c.enabled).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <RankList rows={rankBy(works, key)} empty="評価をつけるとランキングが作られます" />
        </>
      )}

      {mode === 'year' && (
        <>
          <div className="chips" style={{ marginBottom: 10 }}>
            {(years.length ? years : [year]).map((y) => <button key={y} className={`chip ${year === y ? 'on' : ''}`} onClick={() => setYear(y)}>{y}年</button>)}
          </div>
          <RankList rows={rankBy(works, 'overall', (w) => w.years.includes(year))} empty={`${year}年に参加した評価済みの公演はまだありません`} />
        </>
      )}

      {(mode === 'org' || mode === 'format') && <GroupRank by={mode} />}
      {mode === 'mybest' && <MyBest />}
    </div>
  );
}

function RankList({ rows, empty }: { rows: ReturnType<typeof rankBy>; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  let prev: number | null = null, rank = 0;
  return (
    <div className="list">
      {rows.map((r, i) => {
        if (r.score !== prev) rank = i + 1;
        prev = r.score;
        return <WorkRow key={r.work.id} w={r.work} rank={rank} right={<div className="big-score">{r.score.toFixed(1)}</div>} sub={`${r.work.organizerName} · ${r.work.format}${r.work.lastDate ? ' · ' + r.work.lastDate.slice(0, 4) : ''}`} />;
      })}
    </div>
  );
}

function GroupRank({ by }: { by: 'org' | 'format' }) {
  const { works } = useData();
  const [open, setOpen] = useState<string | null>(null);
  const rows = useMemo(() => groupAverages(works, (w) => (by === 'org' ? w.organizerName : w.format)), [works, by]);
  if (!rows.length) return <Empty>評価をつけると集計されます</Empty>;
  return (
    <div className="stack">
      <div className="muted-box">並び順は「補正平均」（評価件数が少ないグループの平均を全体平均に寄せた値）。平均点と件数を併記しています。</div>
      <div className="list">
        {rows.map((g, i) => (
          <div key={g.name} className="card" onClick={() => setOpen(open === g.name ? null : g.name)} style={{ cursor: 'pointer' }}>
            <div className="row">
              <div className={`rank-no ${i < 3 ? 'top' : ''}`}>{i + 1}</div>
              <div className="grow"><b>{g.name}</b><div className="sub">平均 {g.avg.toFixed(1)}（{g.count}件）· 補正 {g.bayes.toFixed(1)}</div></div>
              <div className="big-score">{g.avg.toFixed(1)}</div>
            </div>
            {open === g.name && (
              <div className="list" style={{ marginTop: 8 }}>
                {rankBy(works, 'overall', (w) => (by === 'org' ? w.organizerName : w.format) === g.name).map((r, j) => <WorkRow key={r.work.id} w={r.work} rank={j + 1} />)}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function MyBest() {
  const { byId } = useData();
  const toast = useToast();
  const lists = useLiveQuery(() => db.rankings.filter((r) => !r.deleted).toArray(), [], [] as MyRanking[]);
  const [cur, setCur] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const r = lists.find((x) => x.id === cur) || lists[0];
  const move = (i: number, d: number) => {
    if (!r) return;
    const ids = [...r.workIds];
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    saveRanking({ ...r, workIds: ids });
  };
  return (
    <div className="stack">
      <div className="row wrap">
        <div className="chips grow">{lists.map((l) => <button key={l.id} className={`chip ${r?.id === l.id ? 'on' : ''}`} onClick={() => setCur(l.id)}>{l.name}</button>)}</div>
        <button className="btn sm" onClick={async () => { const name = prompt('ランキング名（例：オールタイムベスト、2026年ベスト）'); if (name) { const n = await saveRanking({ name }); setCur(n.id); } }}>＋ 新規</button>
      </div>
      {!r ? (
        <Empty>手動で順位を決める「マイベスト」を作れます。<br />「＋ 新規」から作成してください。</Empty>
      ) : (
        <>
          <div className="row">
            <h2 className="grow">{r.name}</h2>
            <button className="btn sm" onClick={() => setAdding(true)}>＋ 作品を追加</button>
            <button className="btn sm ghost" onClick={async () => { const name = prompt('名前を変更', r.name); if (name) await saveRanking({ ...r, name }); }}>名前</button>
            <button className="btn sm ghost danger" onClick={async () => { if (confirm(`「${r.name}」を削除しますか？`)) { await deleteRanking(r.id); setCur(null); } }}>削除</button>
          </div>
          {!r.workIds.length && <Empty>作品を追加して、↑↓で順位を入れ替えてください</Empty>}
          <div className="list">
            {r.workIds.map((id, i) => {
              const w = byId.get(id);
              if (!w) return null;
              return (
                <div key={id} className="row">
                  <div className="grow"><WorkRow w={w} rank={i + 1} /></div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <button className="btn sm icon" style={{ height: 28 }} onClick={() => move(i, -1)} disabled={i === 0} aria-label="上へ">↑</button>
                    <button className="btn sm icon" style={{ height: 28 }} onClick={() => move(i, 1)} disabled={i === r.workIds.length - 1} aria-label="下へ">↓</button>
                  </div>
                  <button className="icon-btn" onClick={() => saveRanking({ ...r, workIds: r.workIds.filter((x) => x !== id) })} aria-label="外す">×</button>
                </div>
              );
            })}
          </div>
          <Sheet open={adding} onClose={() => setAdding(false)} title="作品を追加">
            <WorkPicker autoFocus onPick={async (w) => { if (r.workIds.includes(w.id)) return toast('すでに入っています'); await saveRanking({ ...r, workIds: [...r.workIds, w.id] }); toast(`${r.workIds.length + 1}位に追加しました`); }} />
          </Sheet>
        </>
      )}
    </div>
  );
}
