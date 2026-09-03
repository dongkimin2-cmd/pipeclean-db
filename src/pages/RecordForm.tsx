import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useMe } from '../lib/auth';
import { useRequests } from '../lib/data';
import { f1, flowRec, num, pct, today } from '../lib/format';
import { compressPhoto } from '../lib/photo';
import type { Record, Request } from '../lib/types';
import { useUi } from '../lib/ui';

/** 폼에 실어 줄 작업: 신청 건 시공 결과 입력 / 기존 기록 수정 */
export type FormTask = { kind: 'req'; req: Request } | { kind: 'edit', record: Record };

interface Photo { blob: Blob | null; url: string | null }   // blob 없이 url 만 있으면 서버에 이미 있는 사진
const EMPTY: Photo = { blob: null, url: null };

interface Props { task: FormTask | null; taskSeq: number; onDone: (result: 'saved' | 'cancel', wasEdit: boolean) => void }

export default function RecordForm({ task, taskSeq, onDone }: Props) {
  const me = useMe();
  const { toast } = useUi();
  const { reload } = useRequests();
  const [date, setDate] = useState(today());
  const [addr, setAddr] = useState('');
  const [worker, setWorker] = useState(me.name);
  const [b, setB] = useState(''); const [a, setA] = useState('');
  const [qb, setQb] = useState(''); const [qa, setQa] = useState('');
  const [memo, setMemo] = useState('');
  const [phB, setPhB] = useState<Photo>(EMPTY); const [phA, setPhA] = useState<Photo>(EMPTY);
  const [client, setClient] = useState({ name: '', phone: '' });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [linkReq, setLinkReq] = useState<Request | null>(null);
  const [busy, setBusy] = useState(false);
  const fileB = useRef<HTMLInputElement>(null); const fileA = useRef<HTMLInputElement>(null);

  function reset() {
    setDate(today()); setAddr(''); setWorker(me.name); setB(''); setA(''); setQb(''); setQa(''); setMemo('');
    setPhB(EMPTY); setPhA(EMPTY); setClient({ name: '', phone: '' }); setEditingId(null); setLinkReq(null);
  }

  // 새 작업이 들어오면 폼을 비우고 채움 (이전 입력값 잔존 방지)
  useEffect(() => {
    if (!task) return;
    reset();
    if (task.kind === 'req') {
      setAddr(task.req.addr); setClient({ name: task.req.name, phone: task.req.phone }); setLinkReq(task.req);
    } else {
      const r = task.record;
      setEditingId(r.id); setDate(r.work_date); setAddr(r.addr); setWorker(r.worker_name);
      setB(String(r.before_ntu)); setA(String(r.after_ntu)); setQb(String(r.q_before)); setQa(String(r.q_after)); setMemo(r.memo);
      setClient({ name: r.client_name, phone: r.client_phone });
      api.photoUrl(r.photo_before).then(u => setPhB({ blob: null, url: u }));
      api.photoUrl(r.photo_after).then(u => setPhA({ blob: null, url: u }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskSeq]);

  const nb = num(b), na = num(a), nqb = num(qb), nqa = num(qa);
  const p = pct(nb, na), fl = flowRec(nqb, nqa);

  async function pick(which: 'B' | 'A', file: File | undefined) {
    if (!file) return;
    try {
      const blob = await compressPhoto(file);
      const ph = { blob, url: URL.createObjectURL(blob) };
      which === 'B' ? setPhB(ph) : setPhA(ph);
    } catch (e) { toast((e as Error).message); }
  }

  async function save() {
    if (!date) return toast('시공 날짜를 입력하세요');
    if (!addr.trim()) return toast('주소를 입력하세요');
    if (nb === null) return toast('시공 전 탁도를 입력하세요');
    if (na === null) return toast('시공 후 탁도를 입력하세요');
    if (nqb === null) return toast('시공 전 유량을 입력하세요');
    if (nqa === null) return toast('시공 후 유량을 입력하세요');
    if (!phB.url) return toast('시공 전 사진을 등록하세요');
    if (!phA.url) return toast('시공 후 사진을 등록하세요');
    setBusy(true);
    try {
      await api.saveRecord({
        request_id: linkReq?.id ?? null, work_date: date, addr: addr.trim(), worker_name: worker.trim() || me.name,
        client_name: client.name, client_phone: client.phone, before_ntu: nb, after_ntu: na, q_before: nqb, q_after: nqa, memo: memo.trim(),
      }, { before: phB.blob, after: phA.blob }, editingId ?? undefined);
      if (linkReq) { await api.setRequestStatus(linkReq.id, '완료'); await reload(); }
      toast(editingId ? '수정되었습니다' : '저장되었습니다');
      const wasEdit = !!editingId; reset(); onDone('saved', wasEdit);
    } catch (e) { toast('저장 실패: ' + (e as Error).message); }
    finally { setBusy(false); }
  }
  function cancel() { const wasEdit = !!editingId; reset(); toast(wasEdit ? '수정을 취소했습니다' : '입력을 취소했습니다'); onDone('cancel', wasEdit); }

  const banner = editingId
    ? { cls: 'banner edit', kind: '기록 수정 중', main: addr, sub: '저장하면 기존 기록을 덮어씁니다' }
    : linkReq
      ? { cls: 'banner', kind: '신청 건 시공 결과 입력', main: addr, sub: [client.name, client.phone].filter(Boolean).join(' · ') + (client.name || client.phone ? ' — ' : '') + '저장하면 이 신청이 완료 처리됩니다' }
      : null;

  return (
    <section>
      {banner && (
        <div className={banner.cls}>
          <div className="bt"><div className="bk">{banner.kind}</div><div className="bv">{banner.main}</div><div className="bs">{banner.sub}</div></div>
          <button className="btn sm ghost" onClick={cancel}>취소</button>
        </div>
      )}
      <div className="card form-card">
        <div className="field"><label>시공 날짜</label><input type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
        <div className="field wide"><label>주소</label><input value={addr} onChange={e => setAddr(e.target.value)} placeholder="예: 서울 OO구 OO아파트 101동 1203호" autoComplete="street-address" /></div>
        <div className="field"><label>시공기사</label><input value={worker} onChange={e => setWorker(e.target.value)} placeholder="이름" /></div>
        <div className="ntu">
          <div className="b"><label>시공 전 탁도 (NTU)</label><input type="number" step="0.1" inputMode="decimal" placeholder="0.0" value={b} onChange={e => setB(e.target.value)} /></div>
          <div className="a"><label>시공 후 탁도 (NTU)</label><input type="number" step="0.1" inputMode="decimal" placeholder="0.0" value={a} onChange={e => setA(e.target.value)} /></div>
        </div>
        <div className="ntu q">
          <div className="b"><label>시공 전 유량 (L/min)</label><input type="number" step="0.1" inputMode="decimal" placeholder="0.0" value={qb} onChange={e => setQb(e.target.value)} /></div>
          <div className="a"><label>시공 후 유량 (L/min)</label><input type="number" step="0.1" inputMode="decimal" placeholder="0.0" value={qa} onChange={e => setQa(e.target.value)} /></div>
        </div>
        <div className="result">
          {p === null && fl === null ? '전·후 탁도와 유량을 입력하면 감소율·회복률이 계산됩니다' : <>
            {p !== null && <>탁도 감소율<b>{p.toFixed(1)}%</b>{f1(nb)} → {f1(na)} NTU</>}
            {nb !== null && na !== null && na > nb && <span className="alert">시공 후 탁도가 시공 전보다 높습니다 — 전·후가 바뀌지 않았는지 확인하세요</span>}
            {fl !== null && <div style={{ marginTop: 6, borderTop: '1px solid var(--line)', paddingTop: 6 }}>통수능 회복률<b>{fl.toFixed(0)}%</b>{f1(nqb)} → {f1(nqa)} L/min</div>}
            {nqb && nqa && nqa < nqb ? <span className="alert">시공 후 유량이 시공 전보다 적습니다 — 입력을 확인하세요</span> : null}
          </>}
        </div>
        <div className="photos">
          <PhotoBox label="시공 전 사진" tag="tag-b" tagText="시공 전" ph={phB} inputRef={fileB} onPick={f => pick('B', f)} onRemove={() => setPhB(EMPTY)} />
          <PhotoBox label="시공 후 사진" tag="tag-a" tagText="시공 후" ph={phA} inputRef={fileA} onPick={f => pick('A', f)} onRemove={() => setPhA(EMPTY)} />
        </div>
        <div className="field wide" style={{ marginTop: 14 }}><label>비고 <span style={{ fontWeight: 400 }}>(선택)</span></label><input value={memo} onChange={e => setMemo(e.target.value)} placeholder="특이사항" /></div>
        <button className="btn" onClick={save} disabled={busy}>{busy ? '저장 중…' : '기록 저장'}</button>
      </div>
    </section>
  );
}

function PhotoBox({ label, tag, tagText, ph, inputRef, onPick, onRemove }: {
  label: string; tag: string; tagText: string; ph: Photo; inputRef: React.RefObject<HTMLInputElement | null>;
  onPick: (f: File | undefined) => void; onRemove: () => void;
}) {
  return (
    <div>
      <label>{label}</label>
      <input type="file" accept="image/*" hidden ref={inputRef} onChange={e => { onPick(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="ph">
        {ph.url ? <>
          <img src={ph.url} alt={label} onClick={() => inputRef.current?.click()} />
          <span className={tag}>{tagText}</span>
          <button className="rm" title="삭제" onClick={onRemove}>×</button>
        </> : <button className="add" onClick={() => inputRef.current?.click()}><span className="ico">📷</span>사진 촬영 · 선택</button>}
      </div>
    </div>
  );
}
