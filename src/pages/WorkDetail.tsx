import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { useData } from '../lib/store';
import { db } from '../lib/db';
import {
  addAttachment, addUserEvent, clearScore, deleteUserEvent, effectiveStatus, saveIdeaCard, saveReview, setCustomKv, setStatus, setWorkTags, toggleFavorite,
} from '../lib/actions';
import { CREATOR_FIELDS, SPOILER_FIELDS, STATUS_LABEL, STATUS_ORDER, type Participation, type WorkView } from '../lib/types';
import { CriterionSlider, Empty, Field, KV, Lightbox, MdField, RatingInput, Sheet, useToast, WorkCard } from '../components/ui';
import { PhotoGrid, TagList, TagPicker } from '../components/widgets';
import { Markdown } from '../components/Markdown';
import { ParticipationForm } from './ParticipationForm';
import { compressImage } from '../lib/image';
import { eventPhase, fmtDate, fmtPeriod, PHASE_LABEL, todayISO, yen } from '../lib/util';
import { normalizeTitle } from '../lib/normalize';

const TABS = [['info', '概要'], ['log', '記録'], ['rate', '評価'], ['review', '感想'], ['spoiler', 'ネタバレ'], ['creator', '制作メモ'], ['photo', '写真']] as const;
type Tab = (typeof TABS)[number][0];

export default function WorkDetail() {
  const { id } = useParams();
  const { byId } = useData();
  const w = byId.get(id || '');
  const [tab, setTab] = useState<Tab>(() => (sessionStorage.getItem('detail.tab') as Tab) || 'info');
  const go = (t: Tab) => { setTab(t); sessionStorage.setItem('detail.tab', t); };
  if (!w) return <Empty>作品が見つかりません。<Link to="/library">ライブラリへ</Link></Empty>;
  return (
    <div>
      <Hero w={w} />
      <div className="tabs">
        {TABS.map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => go(k)}>
            {l}
            {k === 'log' && w.participations.length ? ` ${w.participations.length}` : ''}
          </button>
        ))}
      </div>
      {tab === 'info' && <InfoTab w={w} />}
      {tab === 'log' && <LogTab w={w} />}
      {tab === 'rate' && <RateTab w={w} />}
      {tab === 'review' && <ReviewTab w={w} />}
      {tab === 'spoiler' && <SpoilerTab w={w} />}
      {tab === 'creator' && <CreatorTab w={w} />}
      {tab === 'photo' && (
        <div className="stack">
          <div className="sub">この作品に紐づくすべての写真（参加記録ごとの写真は「記録」から追加すると日付と紐づきます）</div>
          <PhotoGrid workId={w.id} />
        </div>
      )}
    </div>
  );
}

function Hero({ w }: { w: WorkView }) {
  const nav = useNavigate();
  const [kvOpen, setKvOpen] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const st = effectiveStatus(w);
  return (
    <div className="hero">
      {w.kv && <div className="bg" style={{ backgroundImage: `url("${w.kv}")` }} />}
      {!w.kv && <div className="bg" style={{ background: 'linear-gradient(160deg, #2b3040, #12141a)', filter: 'none' }} />}
      <div className="row" style={{ position: 'relative', marginBottom: 10 }}>
        <button className="icon-btn" style={{ color: '#fff' }} onClick={() => nav(-1)} aria-label="戻る">‹</button>
        <span className="grow" />
        <button className="icon-btn" style={{ color: w.state?.favorite ? 'var(--accent)' : '#fff' }} onClick={() => toggleFavorite(w)} aria-label="お気に入り">{w.state?.favorite ? '★' : '☆'}</button>
        <button className="icon-btn" style={{ color: '#fff' }} onClick={() => setKvOpen(true)} aria-label="KVを設定">🖼</button>
        <button className="icon-btn" style={{ color: '#fff' }} onClick={() => nav(`/work/${w.id}/edit`)} aria-label="編集">✎</button>
      </div>
      <div className="inner">
        <div className="kv-big kv" onClick={() => (w.kv ? setZoom(w.kv) : setKvOpen(true))}>
          <KV w={w} />
        </div>
        <div className="grow">
          <div className="sub">{w.organizerName}{w.series ? ` · ${w.series}` : ''}</div>
          <h1>{w.title}</h1>
          <div className="sub" style={{ marginTop: 4 }}>
            {w.format}
            {w.kind === 'festival' && ' · フェスティバル'}
            {w.origin === 'user' && ' · 手動追加'}
            {w.missingFromCatalog && ' · カタログ外（保存済み情報）'}
          </div>
          <div className="row" style={{ marginTop: 8, gap: 6 }}>
            {w.review?.overall != null && <span className="big-score">{w.review.overall.toFixed(1)}</span>}
            {st !== 'none' && <span className={`badge ${st}`}>{STATUS_LABEL[st]}</span>}
          </div>
        </div>
      </div>
      <KvSheet w={w} open={kvOpen} onClose={() => setKvOpen(false)} />
      <Lightbox src={zoom} onClose={() => setZoom(null)} />
    </div>
  );
}

function KvSheet({ w, open, onClose }: { w: WorkView; open: boolean; onClose: () => void }) {
  const [url, setUrl] = useState(w.state?.customKvUrl || '');
  const file = useRef<HTMLInputElement>(null);
  const toast = useToast();
  return (
    <Sheet open={open} onClose={onClose} title="KV（キービジュアル）を設定">
      <div className="stack">
        <div className="muted-box">公式画像は画像URLを参照する形で表示します（画像そのものは保存・再配布しません）。手元の写真やスクリーンショットを設定した場合は端末内にのみ保存されます。</div>
        <Field label="画像URL（公式サイトのKV画像など）"><input type="url" value={url} placeholder="https://..." onChange={(e) => setUrl(e.target.value)} /></Field>
        <div className="row">
          <button className="btn primary" onClick={async () => { await setCustomKv(w, url.trim() || null, null); toast('KVを設定しました'); onClose(); }}>URLを設定</button>
          <button className="btn" onClick={() => file.current?.click()}>画像をアップロード</button>
          <button className="btn ghost" onClick={async () => { await setCustomKv(w, null, null); setUrl(''); toast('既定に戻しました'); onClose(); }}>既定に戻す</button>
        </div>
        <input ref={file} type="file" accept="image/*" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const { blob, width, height } = await compressImage(f, 1200);
          const a = await addAttachment({ blob, mime: blob.type, name: f.name, kind: 'kv', workId: w.id, width, height });
          await setCustomKv(w, null, a.id);
          toast('KVを設定しました');
          onClose();
        }} />
      </div>
    </Sheet>
  );
}

function InfoTab({ w }: { w: WorkView }) {
  const { works, catalog } = useData();
  const [tagOpen, setTagOpen] = useState(false);
  const [evOpen, setEvOpen] = useState(false);
  const today = todayISO();
  const st = effectiveStatus(w);
  const srcs = useMemo(() => (catalog?.sources || []).filter((s) => w.sourceIds.includes(s.id) || w.events.some((e) => e.sourceIds.includes(s.id))), [catalog, w]);
  const related = useMemo(() => {
    const key = normalizeTitle(w.title);
    return works.filter((x) => x.id !== w.id && (
      (w.series && x.series === w.series) || x.parentId === w.id || w.parentId === x.id || x.versionOf === w.id || w.versionOf === x.id ||
      (key.length > 3 && normalizeTitle(x.title).includes(key.slice(0, 6)))
    )).slice(0, 12);
  }, [works, w]);
  const sameOrg = useMemo(() => works.filter((x) => x.id !== w.id && x.organizerId === w.organizerId && !related.includes(x)).sort((a, b) => (b.review?.overall ?? -1) - (a.review?.overall ?? -1)).slice(0, 12), [works, w, related]);
  return (
    <div className="stack">
      <div className="status-bar">
        {STATUS_ORDER.map((s) => (
          <button key={s} className={st === s ? 'on' : ''} onClick={() => setStatus(w, s)}>{STATUS_LABEL[s]}</button>
        ))}
      </div>
      <div className="row wrap">
        <TagList ids={w.state?.tagIds || []} />
        <button className="btn sm" onClick={() => setTagOpen(true)}>＃ タグを編集</button>
      </div>
      {w.review?.oneLiner && <div className="card"><div className="sub">一言感想</div><div style={{ fontWeight: 700 }}>{w.review.oneLiner}</div></div>}

      <section className="card">
        <h3 style={{ marginBottom: 8 }}>開催情報</h3>
        {w.events.length ? (
          <div className="list">
            {w.events.map((e) => {
              const ph = eventPhase(e.startDate, e.endDate, today, e.ongoing);
              return (
                <div key={e.id} className="muted-box">
                  <div className="row">
                    <b className="grow" style={{ color: 'var(--text)' }}>{[e.pref, e.venue].filter(Boolean).join(' ') || '会場未確認'}</b>
                    <span className={`badge ${ph === 'running' ? 'done' : ph === 'upcoming' ? 'planned' : ''}`}>{PHASE_LABEL[ph]}</span>
                  </div>
                  <div>{fmtPeriod(e.startDate, e.endDate, e.ongoing)}{e.isRevival ? '（再演）' : ''}</div>
                  {e.price && <div>料金：{e.price}</div>}
                  {e.note && <div className="faint">※ {e.note}</div>}
                  <div className="row wrap" style={{ marginTop: 4 }}>
                    {e.officialUrl && <a href={e.officialUrl} target="_blank" rel="noreferrer">特設サイト ↗</a>}
                    {e.ticketUrl && <a href={e.ticketUrl} target="_blank" rel="noreferrer">チケット ↗</a>}
                    {e.origin === 'user' && <button className="btn sm ghost danger" onClick={() => confirm('この開催情報を削除しますか？') && deleteUserEvent(e.id)}>削除</button>}
                  </div>
                </div>
              );
            })}
          </div>
        ) : <div className="sub">開催情報は未登録です</div>}
        <button className="btn sm" style={{ marginTop: 8 }} onClick={() => setEvOpen(true)}>＋ 開催情報を追加（再演・別会場など）</button>
      </section>

      <section className="card">
        <h3 style={{ marginBottom: 8 }}>公演情報</h3>
        <dl className="kvs">
          {w.fullTitle && w.fullTitle !== w.title && (<><dt>正式名称</dt><dd>{w.fullTitle}</dd></>)}
          {w.aliases.length > 0 && (<><dt>別称</dt><dd>{w.aliases.join(' / ')}</dd></>)}
          <dt>制作</dt><dd>{w.organizerName}</dd>
          {w.producer && (<><dt>主催・協力</dt><dd>{w.producer}</dd></>)}
          <dt>形式</dt><dd>{w.format}</dd>
          <dt>制限時間</dt><dd>{w.timeLimit || <span className="faint">未確認</span>}</dd>
          <dt>所要時間</dt><dd>{w.duration || <span className="faint">未確認</span>}</dd>
          <dt>チーム人数</dt><dd>{w.teamSize || <span className="faint">未確認</span>}</dd>
          <dt>公開難易度</dt><dd>{w.difficulty || <span className="faint">未確認</span>}</dd>
          {w.officialUrl && (<><dt>公式</dt><dd><a href={w.officialUrl} target="_blank" rel="noreferrer">{w.officialUrl.replace(/^https?:\/\//, '').slice(0, 40)} ↗</a></dd></>)}
          {w.lastVerified && (<><dt>最終確認</dt><dd>{fmtDate(w.lastVerified)}</dd></>)}
          {w.kvPage && w.kv === w.kvUrl && (<><dt>画像の出典</dt><dd><a href={w.kvPage} target="_blank" rel="noreferrer">{w.kvPage.replace(/^https?:\/\//, '').slice(0, 40)} ↗</a></dd></>)}
        </dl>
        {w.synopsis && <p style={{ marginBottom: 0 }}>{w.synopsis}</p>}
        {w.notes.length > 0 && <div className="sub" style={{ marginTop: 8 }}>{w.notes.map((n, i) => <div key={i}>※ {n}</div>)}</div>}
        {srcs.length > 0 && (
          <details className="fold" style={{ marginTop: 8 }}>
            <summary>情報の出典（{srcs.length}）</summary>
            <ul className="sub" style={{ margin: 0, paddingLeft: 18 }}>
              {srcs.map((s) => <li key={s.id}><a href={s.url} target="_blank" rel="noreferrer">{s.url.replace(/^https?:\/\//, '').slice(0, 60)}</a>（{s.accessedAt}確認）</li>)}
            </ul>
          </details>
        )}
      </section>

      {related.length > 0 && (
        <section><h3 style={{ marginBottom: 8 }}>関連公演</h3><div className="hscroll">{related.map((x) => <WorkCard key={x.id} w={x} />)}</div></section>
      )}
      {sameOrg.length > 0 && (
        <section><h3 style={{ marginBottom: 8 }}>{w.organizerName} の他の公演</h3><div className="hscroll">{sameOrg.map((x) => <WorkCard key={x.id} w={x} />)}</div></section>
      )}

      <Sheet open={tagOpen} onClose={() => setTagOpen(false)} title="タグ">
        <TagPicker selected={w.state?.tagIds || []} onChange={(ids) => setWorkTags(w, ids)} />
      </Sheet>
      <EventSheet w={w} open={evOpen} onClose={() => setEvOpen(false)} />
    </div>
  );
}

const PREFS = ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県', '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'];
export { PREFS };
export function areaOfPref(p?: string | null) {
  if (!p) return '全国・複数';
  if (['京都府', '大阪府', '兵庫県', '奈良県', '滋賀県', '和歌山県'].includes(p)) return '関西';
  if (['愛知県', '岐阜県', '三重県', '静岡県'].includes(p)) return '東海';
  if (['東京都', '神奈川県', '埼玉県', '千葉県', '茨城県', '栃木県', '群馬県'].includes(p)) return '関東';
  return 'その他地域';
}

function EventSheet({ w, open, onClose }: { w: WorkView; open: boolean; onClose: () => void }) {
  const [e, setE] = useState({ pref: '', venue: '', startDate: '', endDate: '', price: '', officialUrl: '', isRevival: false });
  const toast = useToast();
  return (
    <Sheet open={open} onClose={onClose} title="開催情報を追加">
      <div className="stack">
        <div className="grid2">
          <Field label="都道府県"><select value={e.pref} onChange={(x) => setE({ ...e, pref: x.target.value })}><option value="">—</option>{PREFS.map((p) => <option key={p}>{p}</option>)}</select></Field>
          <Field label="会場"><input type="text" value={e.venue} onChange={(x) => setE({ ...e, venue: x.target.value })} /></Field>
          <Field label="開始日"><input type="date" value={e.startDate} onChange={(x) => setE({ ...e, startDate: x.target.value })} /></Field>
          <Field label="終了日"><input type="date" value={e.endDate} onChange={(x) => setE({ ...e, endDate: x.target.value })} /></Field>
        </div>
        <Field label="料金"><input type="text" value={e.price} onChange={(x) => setE({ ...e, price: x.target.value })} /></Field>
        <Field label="特設サイトURL"><input type="url" value={e.officialUrl} onChange={(x) => setE({ ...e, officialUrl: x.target.value })} /></Field>
        <label className="check"><input type="checkbox" checked={e.isRevival} onChange={(x) => setE({ ...e, isRevival: x.target.checked })} />再演</label>
        <button className="btn primary" onClick={async () => {
          await addUserEvent(w.id, { ...e, area: areaOfPref(e.pref), pref: e.pref || null, startDate: e.startDate || null, endDate: e.endDate || null });
          toast('開催情報を追加しました（自分のデータとして保存）');
          onClose();
        }}>追加</button>
      </div>
    </Sheet>
  );
}

function LogTab({ w }: { w: WorkView }) {
  const [edit, setEdit] = useState<Participation | null | 'new'>(null);
  return (
    <div className="stack">
      <button className="btn primary block" onClick={() => setEdit('new')}>＋ 参加記録を追加</button>
      {!w.participations.length && <Empty>まだ参加記録はありません</Empty>}
      {w.participations.map((p) => (
        <div key={p.id} className="card" onClick={() => setEdit(p)} style={{ cursor: 'pointer' }}>
          <div className="row">
            <b className="grow">{p.date ? fmtDate(p.date) : '日付なし'}{p.time ? ` ${p.time}` : ''}</b>
            {p.planned ? <span className="badge planned">予定</span> : p.result === 'success' ? <span className="badge done">成功</span> : p.result === 'fail' ? <span className="badge fail">失敗</span> : null}
          </div>
          <div className="sub">
            {[p.venue, p.partySize ? `${p.partySize}人` : '', p.companions, p.remainingTime ? `残り${p.remainingTime}` : '', p.clearTime ? `クリア${p.clearTime}` : '', p.hintCount != null ? `ヒント${p.hintCount}回` : '', p.extended ? '延長あり' : '', p.price ? yen(p.price) : '', p.contribution != null ? `貢献度${p.contribution}` : ''].filter(Boolean).join(' · ')}
          </div>
          {p.teamMood && <div className="sub">雰囲気：{p.teamMood}</div>}
          {p.memo && <div style={{ marginTop: 4, whiteSpace: 'pre-wrap', fontSize: '0.9rem' }}>{p.memo}</div>}
          <div onClick={(e) => e.stopPropagation()} style={{ marginTop: 8 }}><PhotoGrid workId={w.id} participationId={p.id} editable={false} /></div>
        </div>
      ))}
      {edit && <ParticipationForm key={edit === 'new' ? 'new' : edit.id} w={w} initial={edit === 'new' ? null : edit} open onClose={() => setEdit(null)} />}
    </div>
  );
}

function RateTab({ w }: { w: WorkView }) {
  const { criteria, works } = useData();
  const step = useLiveQuery(() => db.settings.get('scoreStep').then((s) => (s?.value as number) || 0.5), [], 0.5);
  const r = w.review;
  const groups = [['puzzle', '謎解きとしての評価'], ['experience', '体験としての評価'], ['custom', '追加した項目']] as const;
  const near = useMemo(() => {
    if (r?.overall == null) return [];
    return works.filter((x) => x.id !== w.id && x.review?.overall != null && Math.abs(x.review.overall - r.overall!) <= 0.5).sort((a, b) => b.review!.overall! - a.review!.overall!).slice(0, 8);
  }, [works, w.id, r?.overall]);
  const filled = criteria.filter((c) => c.enabled && r?.scores?.[c.id] != null);
  const avg = filled.filter((c) => !c.neutral).map((c) => r!.scores[c.id]);
  return (
    <div className="stack">
      <div className="card">
        <div className="sub" style={{ fontWeight: 700, marginBottom: 6 }}>総合評価（自由に決められます・平均では決まりません）</div>
        <RatingInput value={r?.overall} onChange={(v) => saveReview(w, { overall: v })} />
        {avg.length > 0 && <div className="sub" style={{ marginTop: 6 }}>参考：個別評価（難易度を除く）の平均 {(avg.reduce((a, b) => a + b, 0) / avg.length).toFixed(1)}（{avg.length}項目）</div>}
      </div>
      {near.length > 0 && (
        <div className="card">
          <div className="sub" style={{ fontWeight: 700 }}>近い評価をつけた公演（見比べて調整）</div>
          <div className="list" style={{ marginTop: 6 }}>
            {near.map((x) => (
              <Link key={x.id} to={`/work/${x.id}`} className="row" style={{ color: 'var(--text)' }}>
                <span className="grow" style={{ fontSize: '0.88rem' }}>{x.title}</span>
                <b style={{ color: 'var(--accent)' }}>{x.review!.overall!.toFixed(1)}</b>
              </Link>
            ))}
          </div>
        </div>
      )}
      {groups.map(([g, label]) => {
        const cs = criteria.filter((c) => c.group === g && c.enabled);
        if (!cs.length) return null;
        return (
          <details key={g} className="card" open={g !== 'custom' || cs.length > 0}>
            <summary style={{ cursor: 'pointer', fontWeight: 700 }}>{label}<span className="sub">（{cs.filter((c) => r?.scores?.[c.id] != null).length}/{cs.length}）</span></summary>
            <div style={{ marginTop: 6 }}>
              {cs.map((c) => (
                <CriterionSlider key={c.id} name={c.name} neutral={c.neutral} step={step} value={r?.scores?.[c.id]} onChange={(v) => (v == null ? clearScore(w, c.id) : saveReview(w, { scores: { [c.id]: v } }))} />
              ))}
            </div>
          </details>
        );
      })}
      <div className="sub">評価項目は「設定」で追加・削除・並べ替えできます。すべて任意です。</div>
    </div>
  );
}

function ReviewTab({ w }: { w: WorkView }) {
  const r = w.review;
  const s = (k: 'oneLiner' | 'overallText' | 'good' | 'bad' | 'recommendFor') => (v: string) => saveReview(w, { [k]: v });
  return (
    <div className="stack">
      <div className="muted-box">ここはネタバレなしの感想欄です。自動保存されます。</div>
      <label className="field"><span>一言感想</span><input type="text" defaultValue={r?.oneLiner || ''} onBlur={(e) => e.target.value !== (r?.oneLiner || '') && saveReview(w, { oneLiner: e.target.value })} placeholder="例：最後の5秒で全部ひっくり返った" /></label>
      <MdField label="総合的な感想" value={r?.overallText} onSave={s('overallText')} rows={6} />
      <MdField label="良かった点" value={r?.good} onSave={s('good')} />
      <MdField label="気になった点" value={r?.bad} onSave={s('bad')} />
      <MdField label="どのような人におすすめできるか" value={r?.recommendFor} onSave={s('recommendFor')} />
    </div>
  );
}

function SpoilerTab({ w }: { w: WorkView }) {
  const [open, setOpen] = useState(false);
  const r = w.review;
  const filled = SPOILER_FIELDS.filter(([k]) => r?.spoiler?.[k]).length;
  return (
    <details className="spoiler" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>ネタバレあり（タップで表示）<span className="sub">{filled}項目入力済み</span></summary>
      <div className="inner stack">
        {open && SPOILER_FIELDS.map(([k, label]) => (
          <MdField key={k} label={k === 'bigNazo' ? `★ ${label}` : label} big={k === 'bigNazo'} value={r?.spoiler?.[k]} onSave={(v) => saveReview(w, { spoiler: { [k]: v } })} />
        ))}
      </div>
    </details>
  );
}

function CreatorTab({ w }: { w: WorkView }) {
  const r = w.review;
  const nav = useNavigate();
  const cards = useLiveQuery(() => db.ideaCards.where('workIds').equals(w.id).filter((c) => !c.deleted).toArray(), [w.id], []);
  const [open, setOpen] = useState(false);
  return (
    <div className="stack">
      <div className="muted-box">制作者視点のメモ（ネタバレを含む前提・模倣ではなく設計原理の整理のため）。</div>
      <details className="spoiler" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
        <summary>制作分析メモ（タップで表示）<span className="sub">{CREATOR_FIELDS.filter(([k]) => r?.creator?.[k]).length}項目</span></summary>
        <div className="inner stack">
          {open && CREATOR_FIELDS.map(([k, label]) => (
            <MdField key={k} label={label} value={r?.creator?.[k]} onSave={(v) => saveReview(w, { creator: { [k]: v } })} />
          ))}
        </div>
      </details>
      <div className="section-head" style={{ marginTop: 10 }}>
        <h3>アイデアカード（{cards.length}）</h3>
        <button className="btn sm primary" onClick={async () => { const c = await saveIdeaCard({ title: '無題の仕掛け', workIds: [w.id] }); nav(`/notes?card=${c.id}`); }}>＋ カードを作成</button>
      </div>
      {cards.map((c) => (
        <div key={c.id} className="card idea" onClick={() => nav(`/notes?card=${c.id}`)} style={{ cursor: 'pointer' }}>
          <b>{c.title}</b>
          {c.principle && <div className="sub">原理：{c.principle}</div>}
          <TagList ids={c.tagIds} />
          {!c.spoiler && <Markdown text={c.body.slice(0, 200)} />}
        </div>
      ))}
    </div>
  );
}
