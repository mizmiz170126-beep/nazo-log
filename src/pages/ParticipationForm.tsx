import { useState } from 'react';
import type { Participation, WorkView } from '../lib/types';
import { deleteParticipation, saveParticipation } from '../lib/actions';
import { Field, Sheet, useToast } from '../components/ui';
import { PhotoGrid } from '../components/widgets';
import { fmtPeriod, todayISO } from '../lib/util';

export function ParticipationForm({ w, initial, open, onClose }: { w: WorkView; initial?: Participation | null; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [p, setP] = useState<Partial<Participation>>(() => initial || { date: todayISO(), result: 'unknown', photoIds: [], eventId: w.events.length === 1 ? w.events[0].id : null });
  const [savedId, setSavedId] = useState<string | null>(initial?.id || null);
  const set = (patch: Partial<Participation>) => setP((s) => ({ ...s, ...patch }));
  const num = (v: string) => (v === '' ? null : Number(v));

  const save = async (close = true) => {
    const ev = w.events.find((e) => e.id === p.eventId);
    const rec = await saveParticipation(w, { ...p, id: savedId || undefined, venue: p.venue || ev?.venue || null, planned: !!p.planned });
    setSavedId(rec.id);
    toast('参加記録を保存しました');
    if (close) onClose();
    return rec;
  };

  return (
    <Sheet open={open} onClose={onClose} title={initial ? '参加記録を編集' : '参加記録を追加'} actions={<button className="btn sm primary" onClick={() => save()}>保存</button>}>
      <div className="stack">
        <div className="seg">
          <button className={!p.planned ? 'on' : ''} onClick={() => set({ planned: false })}>参加済み</button>
          <button className={p.planned ? 'on' : ''} onClick={() => set({ planned: true, result: 'unknown' })}>参加予定</button>
        </div>
        <div className="grid2">
          <Field label="参加日"><input type="date" value={p.date || ''} onChange={(e) => set({ date: e.target.value || null })} /></Field>
          <Field label="時刻"><input type="time" value={p.time || ''} onChange={(e) => set({ time: e.target.value || null })} /></Field>
        </div>
        {w.events.length > 0 && (
          <Field label="開催回（会場）">
            <select value={p.eventId || ''} onChange={(e) => set({ eventId: e.target.value || null })}>
              <option value="">選択しない</option>
              {w.events.map((e) => <option key={e.id} value={e.id}>{[e.pref, e.venue].filter(Boolean).join(' ')}（{fmtPeriod(e.startDate, e.endDate, e.ongoing)}）</option>)}
            </select>
          </Field>
        )}
        <Field label="参加会場（自由入力）"><input type="text" value={p.venue || ''} placeholder="例：リアル脱出ゲーム京都店" onChange={(e) => set({ venue: e.target.value })} /></Field>
        {!p.planned && (
          <>
            <div>
              <div className="sub" style={{ marginBottom: 4, fontWeight: 600 }}>結果</div>
              <div className="seg">
                {(['success', 'fail', 'unknown'] as const).map((r) => (
                  <button key={r} className={p.result === r ? 'on' : ''} onClick={() => set({ result: r })}>{r === 'success' ? '🎉 成功' : r === 'fail' ? '💀 失敗' : '—'}</button>
                ))}
              </div>
            </div>
            <div className="grid2">
              <Field label="残り時間"><input type="text" value={p.remainingTime || ''} placeholder="例：3分12秒" onChange={(e) => set({ remainingTime: e.target.value })} /></Field>
              <Field label="実際のクリア時間"><input type="text" value={p.clearTime || ''} placeholder="例：52分" onChange={(e) => set({ clearTime: e.target.value })} /></Field>
              <Field label="ヒント使用回数"><input type="number" inputMode="numeric" min={0} value={p.hintCount ?? ''} onChange={(e) => set({ hintCount: num(e.target.value) })} /></Field>
              <Field label="延長"><select value={p.extended == null ? '' : p.extended ? '1' : '0'} onChange={(e) => set({ extended: e.target.value === '' ? null : e.target.value === '1' })}><option value="">—</option><option value="0">なし</option><option value="1">あり</option></select></Field>
            </div>
          </>
        )}
        <div className="grid2">
          <Field label="参加人数"><input type="number" inputMode="numeric" min={1} value={p.partySize ?? ''} onChange={(e) => set({ partySize: num(e.target.value) })} /></Field>
          <Field label="支払った金額（円）"><input type="number" inputMode="numeric" min={0} value={p.price ?? ''} onChange={(e) => set({ price: num(e.target.value) })} /></Field>
        </div>
        <Field label="一緒に参加した人"><input type="text" value={p.companions || ''} placeholder="例：サークルの友人3人" onChange={(e) => set({ companions: e.target.value })} /></Field>
        {!p.planned && (
          <>
            <Field label={`自分の貢献度 ${p.contribution != null ? p.contribution + ' / 10' : '（未入力）'}`}>
              <input type="range" min={0} max={10} step={1} value={p.contribution ?? 5} style={{ ['--p' as any]: `${(p.contribution ?? 0) * 10}%`, opacity: p.contribution == null ? 0.5 : 1 }} onChange={(e) => set({ contribution: Number(e.target.value) })} />
            </Field>
            <Field label="チームの雰囲気"><input type="text" value={p.teamMood || ''} placeholder="例：役割分担がうまくいった" onChange={(e) => set({ teamMood: e.target.value })} /></Field>
          </>
        )}
        <Field label="その他の自由メモ"><textarea value={p.memo || ''} onChange={(e) => set({ memo: e.target.value })} /></Field>
        <div>
          <div className="sub" style={{ fontWeight: 600, marginBottom: 4 }}>記念写真・ステッカー</div>
          {savedId ? <PhotoGrid workId={w.id} participationId={savedId} /> : <button className="btn sm" onClick={() => save(false)}>先に保存して写真を追加</button>}
        </div>
        <div className="row">
          <button className="btn primary grow" onClick={() => save()}>保存</button>
          {savedId && <button className="btn danger" onClick={async () => { if (confirm('この参加記録を削除しますか？')) { await deleteParticipation(savedId); toast('削除しました'); onClose(); } }}>削除</button>}
        </div>
        <div className="sub">すべての項目は任意です。覚えていない項目は空欄のままで大丈夫です。</div>
      </div>
    </Sheet>
  );
}
