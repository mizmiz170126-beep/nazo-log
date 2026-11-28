import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useData } from '../lib/store';
import { addUserWork, deleteUserWork, updateUserWork } from '../lib/actions';
import { FORMATS, type Work, type WorkFormat } from '../lib/types';
import { similarity } from '../lib/normalize';
import { Field, useToast } from '../components/ui';
import { areaOfPref, PREFS } from './WorkDetail';

interface Form {
  title: string; fullTitle: string; aliases: string; org: string; producer: string; series: string; format: WorkFormat; kind: 'work' | 'festival';
  parentId: string; versionOf: string; officialUrl: string; kvUrl: string; synopsis: string; timeLimit: string; duration: string; teamSize: string; difficulty: string;
  pref: string; venue: string; startDate: string; endDate: string; price: string;
}

export default function WorkEdit() {
  const { id } = useParams();
  const { byId, works } = useData();
  const nav = useNavigate();
  const toast = useToast();
  const existing = id ? byId.get(id) : undefined;
  const isCatalog = existing && existing.origin !== 'user';
  const [f, setF] = useState<Form>(() => ({
    title: existing && !isCatalog ? existing.title : '', fullTitle: (!isCatalog && existing?.fullTitle) || '', aliases: (!isCatalog && existing?.aliases.join('、')) || '',
    org: !isCatalog && existing ? existing.organizerName : '', producer: (!isCatalog && existing?.producer) || '', series: (!isCatalog && existing?.series) || '',
    format: existing?.format || 'ホール型', kind: existing?.kind || 'work', parentId: (!isCatalog && existing?.parentId) || '', versionOf: isCatalog ? existing!.id : existing?.versionOf || '',
    officialUrl: (!isCatalog && existing?.officialUrl) || '', kvUrl: (!isCatalog && existing?.kvUrl) || '', synopsis: (!isCatalog && existing?.synopsis) || '',
    timeLimit: (!isCatalog && existing?.timeLimit) || '', duration: (!isCatalog && existing?.duration) || '', teamSize: (!isCatalog && existing?.teamSize) || '', difficulty: (!isCatalog && existing?.difficulty) || '',
    pref: '', venue: '', startDate: '', endDate: '', price: '',
  }));
  const [assist, setAssist] = useState('');
  const set = (p: Partial<Form>) => setF((s) => ({ ...s, ...p }));

  const dups = useMemo(() => {
    if (f.title.length < 2) return [];
    return works.filter((w) => w.id !== existing?.id).map((w) => ({ w, s: Math.max(similarity(f.title, w.title), ...w.aliases.map((a) => similarity(f.title, a))) })).filter((x) => x.s >= 0.7).sort((a, b) => b.s - a.s).slice(0, 5);
  }, [f.title, works, existing]);
  const festivals = useMemo(() => works.filter((w) => w.kind === 'festival'), [works]);

  const urlAssist = async () => {
    const url = f.officialUrl.trim();
    if (!url) return;
    setAssist('取得中…');
    try {
      const res = await fetch(url);
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const meta = (p: string) => doc.querySelector(`meta[property="${p}"],meta[name="${p}"]`)?.getAttribute('content') || '';
      const title = meta('og:title') || doc.title;
      set({ title: f.title || title.replace(/\s*[|｜-]\s*[^|｜-]+$/, '').trim(), kvUrl: f.kvUrl || meta('og:image'), synopsis: f.synopsis || meta('og:description').slice(0, 200) });
      setAssist('ページの情報を読み込みました。内容を確認してください。');
    } catch {
      setAssist('ブラウザの制限（CORS）でページを直接読み込めませんでした。URLは公式サイトとして保存されます。ページを開いて公演名などを入力してください。GitHub Actions の「Register by URL」を使うと自動で候補登録できます（README参照）。');
    }
  };

  const save = async () => {
    if (!f.title.trim()) return toast('公演名を入力してください');
    const work: Partial<Work> & { title: string } = {
      title: f.title.trim(), fullTitle: f.fullTitle || null, aliases: f.aliases.split(/[、,\n]/).map((s) => s.trim()).filter(Boolean), organizerId: 'u:' + f.org.trim(),
      producer: f.producer || null, series: f.series || null, format: f.format, kind: f.kind, parentId: f.parentId || null, versionOf: f.versionOf || null,
      officialUrl: f.officialUrl || null, kvUrl: f.kvUrl || null, synopsis: f.synopsis || null, timeLimit: f.timeLimit || null, duration: f.duration || null,
      teamSize: f.teamSize || null, difficulty: f.difficulty || null,
    };
    if (existing && !isCatalog) {
      await updateUserWork(existing.id, work);
      toast('保存しました');
      nav(`/work/${existing.id}`, { replace: true });
    } else {
      const nid = await addUserWork(work, { pref: f.pref || null, venue: f.venue || null, startDate: f.startDate || null, endDate: f.endDate || null, price: f.price || null, officialUrl: f.officialUrl || null, area: areaOfPref(f.pref) });
      toast('公演を追加しました');
      nav(`/work/${nid}`, { replace: true });
    }
  };

  return (
    <div className="stack" style={{ maxWidth: 720, margin: '0 auto' }}>
      <div className="page-head">
        <button className="icon-btn" onClick={() => nav(-1)}>‹</button>
        <h1>{existing && !isCatalog ? '公演を編集' : isCatalog ? '別バージョンとして登録' : '公演を手動追加'}</h1>
        <button className="btn primary sm" onClick={save}>保存</button>
      </div>
      {isCatalog && (
        <div className="muted-box">
          「{existing!.title}」はカタログ由来の作品なので、ここでは直接編集しません（カタログ更新で記録が上書きされないよう分離しています）。
          KVの差し替えは作品ページの 🖼、再演・別会場は「開催情報を追加」から登録できます。リメイクや大幅な内容変更があった公演は、この画面で<b>別バージョン</b>として登録してください。
          <div style={{ marginTop: 6 }}><Link to={`/work/${existing!.id}`}>← 作品ページに戻る</Link></div>
        </div>
      )}
      <Field label="公式サイト・特設サイトURL"><div className="row"><input type="url" value={f.officialUrl} onChange={(e) => set({ officialUrl: e.target.value })} placeholder="https://..." /><button className="btn" onClick={urlAssist}>URLから補助入力</button></div></Field>
      {assist && <div className="sub">{assist}</div>}
      <Field label="公演名（必須）"><input type="text" value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      {dups.length > 0 && (
        <div className="banner" style={{ display: 'block' }}>
          <b>同じ公演がすでに登録されているかもしれません</b>
          {dups.map(({ w, s }) => <div key={w.id} className="row"><Link to={`/work/${w.id}`} className="grow">{w.title}（{w.organizerName}）</Link><span className="faint">{Math.round(s * 100)}%</span></div>)}
          <div className="sub">再演・別会場の場合は、既存作品のページから「開催情報を追加」してください。</div>
        </div>
      )}
      <div className="grid2">
        <Field label="制作団体"><input type="text" value={f.org} list="orgs" onChange={(e) => set({ org: e.target.value })} /></Field>
        <Field label="公演形式"><select value={f.format} onChange={(e) => set({ format: e.target.value as WorkFormat })}>{FORMATS.map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="主催・協力"><input type="text" value={f.producer} onChange={(e) => set({ producer: e.target.value })} /></Field>
        <Field label="シリーズ"><input type="text" value={f.series} onChange={(e) => set({ series: e.target.value })} /></Field>
        <Field label="種別"><select value={f.kind} onChange={(e) => set({ kind: e.target.value as any })}><option value="work">作品</option><option value="festival">フェスティバル等（親イベント）</option></select></Field>
        <Field label="親イベント（フェス内の個別公演の場合）"><select value={f.parentId} onChange={(e) => set({ parentId: e.target.value })}><option value="">なし</option>{festivals.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select></Field>
      </div>
      <datalist id="orgs">{[...new Set(works.map((w) => w.organizerName))].map((o) => <option key={o} value={o} />)}</datalist>
      <Field label="正式名称（略称と異なる場合）"><input type="text" value={f.fullTitle} onChange={(e) => set({ fullTitle: e.target.value })} /></Field>
      <Field label="略称・別称（読点区切り）"><input type="text" value={f.aliases} onChange={(e) => set({ aliases: e.target.value })} /></Field>
      {f.versionOf && <div className="sub">別バージョンの元作品：{byId.get(f.versionOf)?.title}</div>}
      <div className="grid2">
        <Field label="制限時間"><input type="text" value={f.timeLimit} onChange={(e) => set({ timeLimit: e.target.value })} /></Field>
        <Field label="想定所要時間"><input type="text" value={f.duration} onChange={(e) => set({ duration: e.target.value })} /></Field>
        <Field label="チーム人数"><input type="text" value={f.teamSize} onChange={(e) => set({ teamSize: e.target.value })} /></Field>
        <Field label="公開されている難易度"><input type="text" value={f.difficulty} onChange={(e) => set({ difficulty: e.target.value })} /></Field>
      </div>
      <Field label="KV画像URL"><input type="url" value={f.kvUrl} onChange={(e) => set({ kvUrl: e.target.value })} /></Field>
      <Field label="紹介文（短い要約）"><textarea value={f.synopsis} onChange={(e) => set({ synopsis: e.target.value })} /></Field>
      {!(existing && !isCatalog) && (
        <section className="card stack">
          <h3>開催情報（任意）</h3>
          <div className="grid2">
            <Field label="都道府県"><select value={f.pref} onChange={(e) => set({ pref: e.target.value })}><option value="">—</option>{PREFS.map((p) => <option key={p}>{p}</option>)}</select></Field>
            <Field label="会場"><input type="text" value={f.venue} onChange={(e) => set({ venue: e.target.value })} /></Field>
            <Field label="開始日"><input type="date" value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} /></Field>
            <Field label="終了日"><input type="date" value={f.endDate} onChange={(e) => set({ endDate: e.target.value })} /></Field>
          </div>
          <Field label="料金"><input type="text" value={f.price} onChange={(e) => set({ price: e.target.value })} /></Field>
        </section>
      )}
      <button className="btn primary block" onClick={save}>保存</button>
      {existing && !isCatalog && (
        <button className="btn danger block" onClick={async () => { if (confirm('この作品を削除しますか？（参加記録・感想は残ります）')) { await deleteUserWork(existing.id); nav('/library'); } }}>この作品を削除</button>
      )}
    </div>
  );
}
