import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useData } from '../lib/store';
import { addUserWork, saveParticipation, saveReview } from '../lib/actions';
import { Field, KV, RatingInput, useToast } from '../components/ui';
import { useWorkSearch } from '../components/widgets';
import { WorkRow } from '../components/ui';
import { eventPhase, fmtPeriod, todayISO } from '../lib/util';
import type { Result, WorkView } from '../lib/types';
import { FORMATS } from '../lib/types';

export default function QuickRecord() {
  const { byId, works } = useData();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const [workId, setWorkId] = useState<string | null>(params.get('work'));
  const [q, setQ] = useState('');
  const [date, setDate] = useState(todayISO());
  const [result, setResult] = useState<Result>('unknown');
  const [overall, setOverall] = useState<number | null>(null);
  const [oneLiner, setOneLiner] = useState('');
  const [newOrg, setNewOrg] = useState('');
  const [newFormat, setNewFormat] = useState('ホール型');
  const [busy, setBusy] = useState(false);
  const res = useWorkSearch(q, 10);
  const w = workId ? byId.get(workId) : undefined;
  const today = todayISO();

  // 検索前の候補：開催中の公演・参加予定（今日に近い順）
  const suggestions = useMemo(() => {
    const planned = works.filter((x) => x.participations.some((p) => p.planned && p.date && p.date <= today));
    const running = works.filter((x) => x.events.some((e) => eventPhase(e.startDate, e.endDate, today, e.ongoing) === 'running' && e.startDate) && !planned.includes(x));
    return [...planned, ...running.sort((a, b) => (b.events[0]?.startDate || '').localeCompare(a.events[0]?.startDate || ''))].slice(0, 8);
  }, [works, today]);

  const save = async () => {
    setBusy(true);
    try {
      let target: WorkView | undefined = w;
      if (!target) {
        if (!q.trim()) return;
        const id = await addUserWork({ title: q.trim(), organizerId: 'u:' + newOrg.trim(), format: newFormat as any });
        // 追加直後はコンテキスト未反映のため最小限のビューを構成
        target = { id, title: q.trim(), aliases: [], organizerId: 'u:' + newOrg.trim(), organizerName: newOrg.trim(), format: newFormat as any, kind: 'work', notes: [], sourceIds: [], lastVerified: '', events: [], participations: [], years: [], origin: 'user' };
      }
      const planned = target.participations.find((p) => p.planned && (!p.date || p.date <= date));
      await saveParticipation(target, { id: planned?.id, date, result, planned: false });
      if (overall != null || oneLiner) await saveReview(target, { ...(overall != null ? { overall } : {}), ...(oneLiner ? { oneLiner } : {}) });
      toast('記録しました！詳しい感想は後からどうぞ');
      nav(`/work/${target.id}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack" style={{ maxWidth: 640, margin: '0 auto' }}>
      <div className="page-head"><h1>クイック記録</h1></div>
      {!w ? (
        <>
          <div className="search-wrap">
            <input type="search" autoFocus value={q} placeholder="参加した公演を検索" onChange={(e) => setQ(e.target.value)} />
          </div>
          {!q && suggestions.length > 0 && (
            <>
              <div className="sub">開催中・参加予定の公演</div>
              <div className="list">{suggestions.map((x) => <div key={x.id} onClickCapture={(e) => { e.preventDefault(); e.stopPropagation(); setWorkId(x.id); }}><WorkRow w={x} /></div>)}</div>
            </>
          )}
          {q && (
            <div className="list">
              {res.map((x) => <div key={x.id} onClickCapture={(e) => { e.preventDefault(); e.stopPropagation(); setWorkId(x.id); }}><WorkRow w={x} /></div>)}
              <div className="card">
                <div className="sub" style={{ marginBottom: 6 }}>見つからない場合：「{q}」を新しい公演として追加して記録</div>
                <div className="grid2">
                  <Field label="制作団体"><input type="text" value={newOrg} onChange={(e) => setNewOrg(e.target.value)} placeholder="任意" /></Field>
                  <Field label="形式"><select value={newFormat} onChange={(e) => setNewFormat(e.target.value)}>{FORMATS.map((f) => <option key={f}>{f}</option>)}</select></Field>
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="wrow" onClick={() => setWorkId(null)}>
          <div className="thumb kv"><KV w={w} /></div>
          <div className="body">
            <div className="title">{w.title}</div>
            <div className="s">{w.organizerName} · {w.events[0] ? fmtPeriod(w.events[0].startDate, w.events[0].endDate) : w.format}</div>
          </div>
          <span className="sub">変更</span>
        </div>
      )}

      {(w || q) && (
        <>
          <Field label="参加日"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <div>
            <div className="sub" style={{ fontWeight: 600, marginBottom: 4 }}>結果</div>
            <div className="seg" style={{ width: '100%' }}>
              {(['success', 'fail', 'unknown'] as const).map((r) => (
                <button key={r} style={{ flex: 1, padding: '10px 0' }} className={result === r ? 'on' : ''} onClick={() => setResult(r)}>{r === 'success' ? '🎉 成功' : r === 'fail' ? '💀 失敗' : '—'}</button>
              ))}
            </div>
          </div>
          <div className="card"><RatingInput value={overall} onChange={setOverall} /></div>
          <Field label="一言感想"><input type="text" value={oneLiner} onChange={(e) => setOneLiner(e.target.value)} placeholder="ネタバレなしで一言" /></Field>
          <button className="btn primary block" style={{ height: 52, fontSize: '1rem' }} disabled={busy} onClick={save}>記録する</button>
          <div className="sub" style={{ textAlign: 'center' }}>評価項目・ネタバレ感想・写真は、作品ページで後から追加できます</div>
        </>
      )}
    </div>
  );
}
