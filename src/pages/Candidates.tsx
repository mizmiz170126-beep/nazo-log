import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, log } from '../lib/db';
import { useData } from '../lib/store';
import { addUserEvent, addUserWork } from '../lib/actions';
import { similarity } from '../lib/normalize';
import { FORMATS, type Candidate, type WorkFormat } from '../lib/types';
import { Empty, useToast } from '../components/ui';
import { fmtPeriod } from '../lib/util';
import { areaOfPref } from './WorkDetail';

/** GitHub Actions（scripts/check-updates.mjs）が生成した候補 + 手動取り込みした候補を確認・承認する */
export default function Candidates() {
  const { works } = useData();
  const toast = useToast();
  const [tab, setTab] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [remoteInfo, setRemoteInfo] = useState('');
  const list = useLiveQuery(() => db.candidates.where('state').equals(tab).reverse().sortBy('detectedAt'), [tab], [] as Candidate[]);

  // リポジトリの public/catalog/candidates.json を取り込む（自動追加はしない）
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}catalog/candidates.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then(async (j: { generatedAt: string; candidates: Candidate[] } | null) => {
        if (!j?.candidates) return;
        let added = 0;
        for (const c of j.candidates) {
          if (!(await db.candidates.get(c.id))) { await db.candidates.put({ ...c, state: 'pending' }); added++; }
        }
        setRemoteInfo(`自動検出：${new Date(j.generatedAt).toLocaleString('ja-JP')} 生成（新着${added}件）`);
      })
      .catch(() => {});
  }, []);

  const matches = useMemo(() => {
    const m = new Map<string, { id: string; title: string; score: number }[]>();
    for (const c of list) {
      m.set(c.id, works.map((w) => ({ id: w.id, title: w.title, score: Math.max(similarity(c.title, w.title), ...w.aliases.map((a) => similarity(c.title, a))) })).filter((x) => x.score >= 0.6).sort((a, b) => b.score - a.score).slice(0, 3));
    }
    return m;
  }, [list, works]);

  const approveNew = async (c: Candidate, format: WorkFormat) => {
    const id = await addUserWork({ title: c.title, organizerId: 'u:' + (c.organizer || ''), format, officialUrl: c.url || null, notes: [`候補から承認（${c.source}）`] }, { pref: c.pref || null, venue: c.venue || null, startDate: c.startDate || null, endDate: c.endDate || null, officialUrl: c.url || null, area: areaOfPref(c.pref) });
    await db.candidates.put({ ...c, state: 'approved', matchWorkId: id });
    await log('candidate', `候補を新規作品として承認：${c.title}`);
    toast('新規作品として追加しました');
  };
  const approveAsEvent = async (c: Candidate, workId: string) => {
    await addUserEvent(workId, { pref: c.pref || null, venue: c.venue || null, startDate: c.startDate || null, endDate: c.endDate || null, officialUrl: c.url || null, area: areaOfPref(c.pref), isRevival: c.kind === 'revival' });
    await db.candidates.put({ ...c, state: 'approved', matchWorkId: workId });
    await log('candidate', `候補を既存作品の開催情報として承認：${c.title}`);
    toast('既存作品の開催情報として追加しました');
  };
  const reject = async (c: Candidate) => {
    await db.candidates.put({ ...c, state: 'rejected' });
  };

  return (
    <div className="stack">
      <div className="page-head"><h1>新規公演の候補</h1></div>
      <div className="muted-box">自動検出や一括取り込みで見つかった公演は、ここで確認してから追加します。無関係なイベントや不正確なデータが勝手に追加されることはありません。{remoteInfo && <div>{remoteInfo}</div>}</div>
      <div className="seg">
        {(['pending', 'approved', 'rejected'] as const).map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'pending' ? '未確認' : t === 'approved' ? '承認済み' : '却下'}</button>)}
      </div>
      {!list.length && <Empty>{tab === 'pending' ? '未確認の候補はありません' : '—'}</Empty>}
      {list.map((c) => <CandidateCard key={c.id} c={c} matches={matches.get(c.id) || []} onNew={approveNew} onEvent={approveAsEvent} onReject={reject} readonly={tab !== 'pending'} />)}
    </div>
  );
}

function CandidateCard({ c, matches, onNew, onEvent, onReject, readonly }: { c: Candidate; matches: { id: string; title: string; score: number }[]; onNew: (c: Candidate, f: WorkFormat) => void; onEvent: (c: Candidate, id: string) => void; onReject: (c: Candidate) => void; readonly: boolean }) {
  const [format, setFormat] = useState<WorkFormat>((FORMATS.includes(c.format as WorkFormat) ? c.format : 'ホール型') as WorkFormat);
  return (
    <div className="card stack">
      <div className="row">
        <b className="grow">{c.title}</b>
        <span className="tag">{c.kind === 'revival' ? '再演?' : c.kind === 'update' ? '更新' : '新作?'}</span>
      </div>
      <div className="sub">{[c.organizer, c.pref, c.venue, fmtPeriod(c.startDate, c.endDate)].filter(Boolean).join(' · ')}</div>
      <div className="sub">検出元：{c.source}（{c.detectedAt}）{c.url && <> · <a href={c.url} target="_blank" rel="noreferrer">ページを開く ↗</a></>}</div>
      {matches.length > 0 && (
        <div className="muted-box">
          <b>重複・再演の可能性</b>
          {matches.map((m) => (
            <div key={m.id} className="row">
              <Link to={`/work/${m.id}`} className="grow">{m.title}</Link>
              <span className="faint">{Math.round(m.score * 100)}%</span>
              {!readonly && <button className="btn sm" onClick={() => onEvent(c, m.id)}>この作品の開催として追加</button>}
            </div>
          ))}
        </div>
      )}
      {!readonly && (
        <div className="row wrap">
          <select value={format} onChange={(e) => setFormat(e.target.value as WorkFormat)} style={{ width: 'auto' }}>{FORMATS.map((f) => <option key={f}>{f}</option>)}</select>
          <button className="btn primary sm" onClick={() => onNew(c, format)}>新規作品として承認</button>
          <button className="btn sm ghost" onClick={() => onReject(c)}>却下</button>
        </div>
      )}
    </div>
  );
}
