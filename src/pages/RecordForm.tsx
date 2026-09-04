import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import Grade from '../components/Grade';
import { useMe } from '../lib/auth';
import { notifyComplete } from '../lib/calendar';
import { useRequests } from '../lib/data';
import { systemResults } from '../lib/domain';
import { num, today } from '../lib/format';
import { compressPhoto } from '../lib/photo';
import type { PhotoSlot, Record, RecordInput, Request } from '../lib/types';
import { useUi } from '../lib/ui';

/** 폼에 실어 줄 작업: 신청 건 시공 결과 입력 / 기존 기록 수정 */
export type FormTask = { kind: 'req'; req: Request } | { kind: 'edit', record: Record };

interface Photo { blob: Blob | null; url: string | null }   // blob 없이 url 만 있으면 서버에 이미 있는 사진
const EMPTY: Photo = { blob: null, url: null };
const EMPTY_SET: { [k in PhotoSlot]: Photo } = { s_dirty: EMPTY, s_clean: EMPTY, h_dirty: EMPTY, h_clean: EMPTY };
const MATERIALS = ['', '아연도강관', '동관', 'PB관', '모름'];

interface Props { task: FormTask | null; taskSeq: number; onDone: (result: 'saved' | 'cancel', wasEdit: boolean) => void }

export default function RecordForm({ task, taskSeq, onDone }: Props) {
  const me = useMe();
  const { toast } = useUi();
  const { reload } = useRequests();
  const [date, setDate] = useState(today());
  const [addr, setAddr] = useState('');
  const [worker, setWorker] = useState(me.name);   // 시공기사 — 로그인 계정 이름 고정, 수정 모드에서는 기존 기록의 기사
  const [year, setYear] = useState('');
  const [mat, setMat] = useState('');
  const [useS, setUseS] = useState(true);    // 수도배관 시공 여부
  const [useH, setUseH] = useState(true);    // 난방배관 시공 여부
  const [sd, setSd] = useState(''); const [sc, setSc] = useState('');
  const [hd, setHd] = useState(''); const [hc, setHc] = useState('');
  const [memo, setMemo] = useState('');
  const [photos, setPhotos] = useState(EMPTY_SET);
  const [client, setClient] = useState({ name: '', phone: '' });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [linkReq, setLinkReq] = useState<Request | null>(null);
  const [busy, setBusy] = useState(false);

  function reset() {
    setDate(today()); setAddr(''); setWorker(me.name); setYear(''); setMat('');
    setUseS(true); setUseH(true); setSd(''); setSc(''); setHd(''); setHc(''); setMemo('');
    setPhotos(EMPTY_SET); setClient({ name: '', phone: '' }); setEditingId(null); setLinkReq(null);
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
      setYear(r.completion_year === null ? '' : String(r.completion_year)); setMat(r.pipe_material);
      setUseS(r.s_dirty !== null); setUseH(r.h_dirty !== null);
      setSd(r.s_dirty === null ? '' : String(r.s_dirty)); setSc(r.s_clean === null ? '' : String(r.s_clean));
      setHd(r.h_dirty === null ? '' : String(r.h_dirty)); setHc(r.h_clean === null ? '' : String(r.h_clean));
      setMemo(r.memo); setClient({ name: r.client_name, phone: r.client_phone });
      (['s_dirty', 's_clean', 'h_dirty', 'h_clean'] as PhotoSlot[]).forEach(slot => {
        api.photoUrl(r[('photo_' + slot) as 'photo_s_dirty']).then(u => setPhotos(p => ({ ...p, [slot]: { blob: null, url: u } })));
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskSeq]);

  async function pick(slot: PhotoSlot, file: File | undefined) {
    if (!file) return;
    try {
      const blob = await compressPhoto(file);
      setPhotos(p => ({ ...p, [slot]: { blob, url: URL.createObjectURL(blob) } }));
    } catch (e) { toast((e as Error).message); }
  }

  /** 켜져 있는 계통 하나를 검증 — 문제 있으면 안내 문구 반환 (사진은 선택) */
  function checkSystem(name: string, d: string, c: string): string | null {
    if (num(d) === null) return `${name}의 청소 중 녹물 탁도를 입력하세요`;
    if (num(c) === null) return `${name}의 세척 후 탁도를 입력하세요`;
    return null;
  }

  async function save() {
    if (!date) return toast('시공 날짜를 입력하세요');
    if (!addr.trim()) return toast('주소를 입력하세요');
    if (!useS && !useH) return toast('수도·난방 중 시공한 계통을 하나 이상 켜 주세요');
    const eS = useS ? checkSystem('수도배관', sd, sc) : null;
    if (eS) return toast(eS);
    const eH = useH ? checkSystem('난방배관', hd, hc) : null;
    if (eH) return toast(eH);
    const input: RecordInput = {
      request_id: linkReq?.id ?? null, work_date: date, addr: addr.trim(),
      completion_year: num(year) === null ? null : Math.round(num(year)!), pipe_material: mat,
      worker_name: editingId ? (worker || me.name) : me.name, client_name: client.name, client_phone: client.phone,
      s_dirty: useS ? num(sd) : null, s_clean: useS ? num(sc) : null,
      h_dirty: useH ? num(hd) : null, h_clean: useH ? num(hc) : null,
      memo: memo.trim(),
    };
    setBusy(true);
    try {
      await api.saveRecord(input, {
        s_dirty: useS ? photos.s_dirty.blob : null, s_clean: useS ? photos.s_clean.blob : null,
        h_dirty: useH ? photos.h_dirty.blob : null, h_clean: useH ? photos.h_clean.blob : null,
      }, editingId ?? undefined);
      if (linkReq) { await api.setRequestStatus(linkReq.id, '완료'); await reload(); }
      if (!editingId) notifyComplete(input, me.phone);   // 완료 이메일 알림 (설정된 경우, 실패해도 무시)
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
        <div className="field"><label>시공기사</label>
          <input value={editingId ? worker : [me.name, me.phone].filter(Boolean).join(' · ')} readOnly tabIndex={-1} className="ro" title="로그인한 기사 계정으로 고정됩니다" /></div>
        <div className="field wide">
          <div className="two">
            <div><label>준공연도 <span style={{ fontWeight: 400 }}>(선택)</span></label><input type="number" inputMode="numeric" placeholder="예: 1995" value={year} onChange={e => setYear(e.target.value)} /></div>
            <div><label>배관 재질 <span style={{ fontWeight: 400 }}>(선택)</span></label>
              <select value={mat} onChange={e => setMat(e.target.value)}>{MATERIALS.map(m => <option key={m} value={m}>{m || '선택 안 함'}</option>)}</select></div>
          </div>
        </div>
        <SystemInput name="수도배관 (급수)" on={useS} setOn={setUseS} d={sd} setD={setSd} c={sc} setC={setSc}
          pd={photos.s_dirty} pc={photos.s_clean} pickD={f => pick('s_dirty', f)} pickC={f => pick('s_clean', f)}
          rmD={() => setPhotos(p => ({ ...p, s_dirty: EMPTY }))} rmC={() => setPhotos(p => ({ ...p, s_clean: EMPTY }))} sys="s" />
        <SystemInput name="난방배관" on={useH} setOn={setUseH} d={hd} setD={setHd} c={hc} setC={setHc}
          pd={photos.h_dirty} pc={photos.h_clean} pickD={f => pick('h_dirty', f)} pickC={f => pick('h_clean', f)}
          rmD={() => setPhotos(p => ({ ...p, h_dirty: EMPTY }))} rmC={() => setPhotos(p => ({ ...p, h_clean: EMPTY }))} sys="h" />
        <div className="field wide" style={{ marginTop: 8 }}><label>비고 <span style={{ fontWeight: 400 }}>(선택)</span></label><input value={memo} onChange={e => setMemo(e.target.value)} placeholder="특이사항" /></div>
        <button className="btn" onClick={save} disabled={busy}>{busy ? '저장 중…' : '기록 저장'}</button>
      </div>
    </section>
  );
}

/* ── 계통 하나(수도/난방)의 입력 블록 ── */
function SystemInput({ name, on, setOn, d, setD, c, setC, pd, pc, pickD, pickC, rmD, rmC, sys }: {
  name: string; on: boolean; setOn: (v: boolean) => void;
  d: string; setD: (v: string) => void; c: string; setC: (v: string) => void;
  pd: Photo; pc: Photo; pickD: (f: File | undefined) => void; pickC: (f: File | undefined) => void;
  rmD: () => void; rmC: () => void; sys: 's' | 'h';
}) {
  const nd = num(d), nc = num(c);
  const res = on && nd !== null && nc !== null
    ? systemResults(sys === 's' ? { s_dirty: nd, s_clean: nc, h_dirty: null, h_clean: null } : { s_dirty: null, s_clean: null, h_dirty: nd, h_clean: nc })[0]
    : null;
  return (
    <div className={'sys' + (on ? '' : ' off')}>
      <div className="syshead">
        <b>{name}</b><span className="sp" />
        <label><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} />시공함</label>
      </div>
      {on && <>
        <div className="ntu">
          <div className="d"><label>청소 중 녹물 탁도 (NTU)</label><input type="number" step="0.01" inputMode="decimal" placeholder="0.00" value={d} onChange={e => setD(e.target.value)} /></div>
          <div className="c"><label>세척 후 탁도 (NTU)</label><input type="number" step="0.001" inputMode="decimal" placeholder="0.000" value={c} onChange={e => setC(e.target.value)} /></div>
        </div>
        {res && (
          <div className="sysline">
            <Grade n={res.gradeBefore} /><span className="arrow">→</span><Grade n={res.gradeAfter} />
            {res.factorLine && <> · {res.factorLine.replace('물이 ', '').replace('졌습니다', '짐')}</>}
            <div style={{ marginTop: 3 }}>{res.pass ? '✓ ' : ''}{res.verdict}</div>
            {nd !== null && nc !== null && nc > nd && <span className="alert">세척 후 탁도가 녹물 탁도보다 높습니다 — 입력이 바뀌지 않았는지 확인하세요</span>}
          </div>
        )}
        <div className="photos">
          <PhotoBox label="녹물 사진 (선택)" tag="tag-d" tagText="세척 전 · 녹물" ph={pd} onPick={pickD} onRemove={rmD} />
          <PhotoBox label="깨끗해진 물 사진 (선택)" tag="tag-c" tagText="세척 후" ph={pc} onPick={pickC} onRemove={rmC} />
        </div>
      </>}
    </div>
  );
}

function PhotoBox({ label, tag, tagText, ph, onPick, onRemove }: {
  label: string; tag: string; tagText: string; ph: Photo;
  onPick: (f: File | undefined) => void; onRemove: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div>
      <label>{label}</label>
      <input type="file" accept="image/*" hidden ref={ref} onChange={e => { onPick(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="ph">
        {ph.url ? <>
          <img src={ph.url} alt={label} onClick={() => ref.current?.click()} />
          <span className={tag}>{tagText}</span>
          <button className="rm" title="삭제" onClick={onRemove}>×</button>
        </> : <button className="add" onClick={() => ref.current?.click()}><span className="ico">📷</span>사진 촬영 · 선택</button>}
      </div>
    </div>
  );
}
