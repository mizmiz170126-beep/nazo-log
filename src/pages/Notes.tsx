import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { useData } from '../lib/store';
import { deleteIdeaCard, saveIdeaCard } from '../lib/actions';
import { CREATOR_FIELDS, type IdeaCard } from '../lib/types';
import { searchKey } from '../lib/normalize';
import { Empty, Field, MdField, Sheet, useToast } from '../components/ui';
import { TagList, TagPicker, WorkPicker } from '../components/widgets';
import { Markdown } from '../components/Markdown';

export default function Notes() {
  const { works, tags, byId } = useData();
  const [params, setParams] = useSearchParams();
  const cards = useLiveQuery(() => db.ideaCards.filter((c) => !c.deleted).toArray(), [], [] as IdeaCard[]);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [mode, setMode] = useState<'cards' | 'memos'>('cards');
  const [reveal, setReveal] = useState(false);
  const editing = params.get('card');
  const toast = useToast();

  const k = searchKey(q);
  const shownCards = useMemo(() => cards
    .filter((c) => !tag || c.tagIds.includes(tag))
    .filter((c) => !k || searchKey([c.title, c.body, c.principle, ...c.workIds.map((id) => byId.get(id)?.title)].join(' ')).includes(k))
    .sort((a, b) => b.updatedAt - a.updatedAt), [cards, tag, k, byId]);

  const memos = useMemo(() => {
    const out: { w: (typeof works)[number]; field: string; label: string; text: string }[] = [];
    for (const w of works) {
      const c = w.review?.creator;
      if (!c) continue;
      if (tag && !w.state?.tagIds.includes(tag)) continue;
      for (const [f, label] of CREATOR_FIELDS) {
        const t = c[f];
        if (t && (!k || searchKey(t + w.title).includes(k))) out.push({ w, field: f, label, text: t });
      }
    }
    return out;
  }, [works, tag, k]);

  // 複数公演に共通する仕組み：タグごとのカード数・作品数
  const tagSummary = useMemo(() => tags.map((t) => ({ t, cards: cards.filter((c) => c.tagIds.includes(t.id)).length, works: new Set(cards.filter((c) => c.tagIds.includes(t.id)).flatMap((c) => c.workIds)).size })).filter((x) => x.cards > 0).sort((a, b) => b.works - a.works), [tags, cards]);

  return (
    <div>
      <div className="page-head">
        <h1>制作ノート</h1>
        <button className="btn sm primary" onClick={async () => { const c = await saveIdeaCard({ title: '無題の仕掛け' }); setParams({ card: c.id }); }}>＋ カード</button>
      </div>
      <div className="muted-box" style={{ marginBottom: 10 }}>個々の仕掛けを「アイデアカード」として抽象化し、面白さを生む設計原理を整理するためのノートです。カードと作品ごとの制作分析メモを横断検索できます。</div>
      <div className="search-wrap" style={{ marginBottom: 8 }}><input type="search" placeholder="仕掛け・原理・メモを横断検索" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="row wrap" style={{ marginBottom: 10 }}>
        <div className="seg">
          <button className={mode === 'cards' ? 'on' : ''} onClick={() => setMode('cards')}>アイデアカード {shownCards.length}</button>
          <button className={mode === 'memos' ? 'on' : ''} onClick={() => setMode('memos')}>制作分析メモ {memos.length}</button>
        </div>
        <select value={tag} onChange={(e) => setTag(e.target.value)} style={{ width: 'auto' }}>
          <option value="">すべてのタグ</option>
          {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} />ネタバレ本文を表示</label>
      </div>

      {tagSummary.length > 0 && !q && !tag && mode === 'cards' && (
        <section className="section" style={{ marginTop: 0 }}>
          <h3 style={{ marginBottom: 6 }}>共通する仕組み（タグ別）</h3>
          <div className="chips wrap">{tagSummary.map(({ t, cards, works }) => <button key={t.id} className="chip" onClick={() => setTag(t.id)}>{t.name}<span className="faint">{cards}枚・{works}作品</span></button>)}</div>
        </section>
      )}

      {mode === 'cards' ? (
        shownCards.length ? (
          <div className="list">
            {shownCards.map((c) => (
              <div key={c.id} className="card idea" style={{ cursor: 'pointer' }} onClick={() => setParams({ card: c.id })}>
                <div className="row"><b className="grow">{c.title}</b>{c.spoiler && <span className="tag">ネタバレ</span>}</div>
                {c.principle && <div className="sub">設計原理：{c.principle}</div>}
                <div className="sub">{c.workIds.map((id) => byId.get(id)?.title).filter(Boolean).join(' / ')}</div>
                <TagList ids={c.tagIds} revealSpoiler={reveal} />
                {(reveal || !c.spoiler) && <Markdown text={c.body.length > 300 ? c.body.slice(0, 300) + '…' : c.body} />}
              </div>
            ))}
          </div>
        ) : <Empty>アイデアカードはまだありません。作品ページの「制作メモ」タブや右上の「＋ カード」から作成できます。</Empty>
      ) : memos.length ? (
        <div className="list">
          {memos.map((m) => (
            <div key={m.w.id + m.field} className="card">
              <div className="row"><Link to={`/work/${m.w.id}`} className="grow"><b>{m.w.title}</b></Link><span className="tag">{m.label}</span></div>
              {reveal ? <Markdown text={m.text} /> : <div className="sub">（ネタバレ本文は伏せています）</div>}
            </div>
          ))}
        </div>
      ) : <Empty>制作分析メモはまだありません。</Empty>}

      {editing && <CardEditor id={editing} onClose={() => { setParams({}); toast('保存しました'); }} />}
    </div>
  );
}

function CardEditor({ id, onClose }: { id: string; onClose: () => void }) {
  const { byId } = useData();
  const c = useLiveQuery(() => db.ideaCards.get(id), [id]);
  const [pick, setPick] = useState(false);
  if (!c) return null;
  const upd = (patch: Partial<IdeaCard>) => saveIdeaCard({ ...c, ...patch });
  return (
    <Sheet open onClose={onClose} title="アイデアカード" actions={<button className="btn sm ghost danger" onClick={async () => { if (confirm('このカードを削除しますか？')) { await deleteIdeaCard(c.id); onClose(); } }}>削除</button>}>
      <div className="stack">
        <Field label="タイトル（仕掛けの名前）"><input type="text" defaultValue={c.title} onBlur={(e) => upd({ title: e.target.value || '無題' })} /></Field>
        <Field label="抽象化した設計原理（一文で）"><input type="text" defaultValue={c.principle || ''} placeholder="例：前半で当然視させたルールを、終盤で別の読み方に反転させる" onBlur={(e) => upd({ principle: e.target.value })} /></Field>
        <MdField label="内容（Markdown）" value={c.body} rows={8} onSave={(v) => upd({ body: v })} />
        <label className="check"><input type="checkbox" checked={c.spoiler} onChange={(e) => upd({ spoiler: e.target.checked })} />ネタバレを含む（一覧で本文を伏せる）</label>
        <div>
          <div className="sub" style={{ fontWeight: 600 }}>関連する公演</div>
          <div className="chips wrap" style={{ margin: '6px 0' }}>
            {c.workIds.map((wid) => <span key={wid} className="tag">{byId.get(wid)?.title || wid}<button className="icon-btn" style={{ fontSize: 12 }} onClick={() => upd({ workIds: c.workIds.filter((x) => x !== wid) })}>×</button></span>)}
            <button className="btn sm" onClick={() => setPick(!pick)}>＋ 公演を紐づけ</button>
          </div>
          {pick && <WorkPicker autoFocus onPick={(w) => { if (!c.workIds.includes(w.id)) upd({ workIds: [...c.workIds, w.id] }); setPick(false); }} />}
        </div>
        <div><div className="sub" style={{ fontWeight: 600, marginBottom: 4 }}>タグ（共通する仕組みでまとめる）</div><TagPicker selected={c.tagIds} onChange={(ids) => upd({ tagIds: ids })} /></div>
        <button className="btn primary" onClick={onClose}>閉じる</button>
      </div>
    </Sheet>
  );
}
