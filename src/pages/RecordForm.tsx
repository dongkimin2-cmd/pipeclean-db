import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useMe } from '../lib/auth';
import { useRequests } from '../lib/data';
import { systemResults } from '../lib/domain';
import { num, today } from '../lib/format';
import { googleEnabled, submitReport } from '../lib/google';
import { compressPhoto } from '../lib/photo';
import { extrasPrice, type Apartment, type PhotoSlot, type RecordData, type RecordInput, type Request } from '../lib/types';
import { useUi } from '../lib/ui';

interface Photo { blob: Blob | null; url: string | null }
const EMPTY: Photo = { blob: null, url: null };
const EMPTY_SET: { [k in PhotoSlot]: Photo } = { s_dirty: EMPTY, s_clean: EMPTY, h_dirty: EMPTY, h_clean: EMPTY };
const MATERIALS = ['', '아연도강관', '동관', 'PB관', '모름'];

/** 시공 결과 입력 — 신청 건(task)에 대해서만. 저장하면 구글 드라이브·시트로 전송되고 신청은 완료 처리됨 */
interface Props { task: Request | null; taskSeq: number; onDone: (result: 'saved' | 'cancel') => void }

export default function RecordForm({ task, taskSeq, onDone }: Props) {
  const me = useMe();
  const { toast } = useUi();
  const { reload } = useRequests();
  const [date, setDate] = useState(today());
  const [addr, setAddr] = useState('');
  const [apts, setApts] = useState<Apartment[]>([]);   // 준공연도는 설정 탭 단지 정보에서 가져옴(입력란 없음)
  const [mat, setMat] = useState('');
  const [useS, setUseS] = useState(true);    // 수도배관 시공 여부
  const [useH, setUseH] = useState(true);    // 난방배관 시공 여부
  const [sd, setSd] = useState(''); const [sc, setSc] = useState('');
  const [hd, setHd] = useState(''); const [hc, setHc] = useState('');
  const [memo, setMemo] = useState('');
  // 29차: 받은 금액(선택) — 비우면 신청의 평형 가격으로 집계. 할인 버튼(후기 작성 −10,000(51차, 이전 −20,000) · QR 신청 −10,000)을 켜면 평형 가격에서 자동 차감, 직접 고치면 그 값 우선
  const [price, setPrice] = useState('');          // 직접 입력한 금액(숫자만). '' = 직접 입력 없음
  const [disc, setDisc] = useState({ review: false, qr: false });

  const [photos, setPhotos] = useState(EMPTY_SET);
  const [client, setClient] = useState({ name: '', phone: '' });
  const [linkReq, setLinkReq] = useState<Request | null>(null);
  const [busy, setBusy] = useState(false);
  const DISCOUNTS: [keyof typeof disc, string, number][] = [['review', '후기 작성', 10000], ['qr', 'QR 신청', 10000]];
  const basePrice = linkReq ? extrasPrice(linkReq.extras) : 0;
  const discTotal = (disc.review ? 10000 : 0) + (disc.qr ? 10000 : 0);
  const autoPrice = basePrice ? Math.max(0, basePrice - discTotal) : 0;   // 할인 적용가(평형 가격이 있을 때만)
  const finalPrice = price ? Number(price) : (discTotal && basePrice ? autoPrice : null);   // 저장값: 직접 입력 > 할인 적용가 > null(평형 가격 그대로)

  function reset() {
    setDate(today()); setAddr(''); setMat('');
    setUseS(true); setUseH(true); setSd(''); setSc(''); setHd(''); setHc(''); setMemo(''); setPrice(''); setDisc({ review: false, qr: false });
    setPhotos(EMPTY_SET); setClient({ name: '', phone: '' }); setLinkReq(null);
  }

  useEffect(() => { api.adminListApartments().then(setApts).catch(() => {}); }, [taskSeq]);   // 단지 정보(준공연도)
  // 주소가 속한 단지의 준공연도 (단지명이 주소 앞에 붙음)
  const builtYear = apts.filter(a => addr === a.name || addr.startsWith(a.name + ' ')).sort((a, b) => b.name.length - a.name.length)[0]?.built_year ?? null;
  // 새 작업이 들어오면 폼을 비우고 채움 (이전 입력값 잔존 방지)
  useEffect(() => {
    if (!task) return;
    reset();
    setAddr(task.addr); setClient({ name: task.name, phone: task.phone }); setLinkReq(task);
    setPrice(''); setDisc({ review: false, qr: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskSeq]);

  async function pick(slot: PhotoSlot, file: File | undefined) {
    if (!file) return;
    try {
      const blob = await compressPhoto(file);
      setPhotos(p => ({ ...p, [slot]: { blob, url: URL.createObjectURL(blob) } }));
    } catch (e) { toast((e as Error).message); }
  }

  /** 켜져 있는 계통 하나를 검증 — 21차: 탁도·사진은 선택. 탁도를 적었다면 숫자여야 함(빈 칸은 미측정) */
  function checkSystem(name: string, d: string, c: string): string | null {
    if (d.trim() !== '' && num(d) === null) return `${name}의 청소 중 녹물 탁도는 숫자로 입력하세요`;
    if (c.trim() !== '' && num(c) === null) return `${name}의 세정 후 탁도는 숫자로 입력하세요`;
    return null;
  }

  async function save() {
    if (!linkReq) return toast('신청 건이 없습니다 — 내 일정 탭에서 다시 시작하세요');
    if (!googleEnabled) return toast('구글 연동(VITE_CAL_WEBHOOK_URL)이 설정되지 않아 리포트를 저장할 수 없습니다');
    if (!date) return toast('시공 날짜를 입력하세요');
    if (!addr.trim()) return toast('주소를 입력하세요');
    if (!useS && !useH) return toast('수도·난방 중 시공한 계통을 하나 이상 켜 주세요');
    const eS = useS ? checkSystem('수도배관', sd, sc) : null;
    if (eS) return toast(eS);
    const eH = useH ? checkSystem('난방배관', hd, hc) : null;
    if (eH) return toast(eH);
    const systems: ('s' | 'h')[] = [...(useS ? ['s' as const] : []), ...(useH ? ['h' as const] : [])];
    const input: RecordInput = {
      request_id: linkReq?.id ?? null, work_date: date, addr: addr.trim(),
      completion_year: builtYear, pipe_material: mat,   // 준공연도 = 단지 정보(설정 탭)
      worker_name: me.name, client_name: client.name, client_phone: client.phone,
      s_dirty: useS ? num(sd) : null, s_clean: useS ? num(sc) : null,
      h_dirty: useH ? num(hd) : null, h_clean: useH ? num(hc) : null,
      systems, price: finalPrice,
      memo: [memo.trim(), discTotal ? '할인: ' + DISCOUNTS.filter(d => disc[d[0]]).map(d => `${d[1]} −${d[2].toLocaleString('ko-KR')}원`).join(', ') : ''].filter(Boolean).join(' · '),
    };
    setBusy(true);
    try {
      // 1) 구글 드라이브·시트에 리포트 저장 (사진·PDF·시트 한 줄 + 완료 메일 + 출동 일정 삭제). 실패하면 여기서 멈추고 입력은 유지됨
      const res = await submitReport(input, me, {
        s_dirty: useS ? photos.s_dirty.blob : null, s_clean: useS ? photos.s_clean.blob : null,
        h_dirty: useH ? photos.h_dirty.blob : null, h_clean: useH ? photos.h_clean.blob : null,
      });
      // 2) 신청을 완료 처리하고 리포트 폴더 링크·결과값을 남김 (관리자가 나중에 수정할 수 있게)
      const rec: RecordData = {
        work_date: input.work_date, completion_year: input.completion_year, pipe_material: input.pipe_material,
        worker_name: input.worker_name, worker_phone: me.phone, client_phone: input.client_phone,
        s_dirty: input.s_dirty, s_clean: input.s_clean, h_dirty: input.h_dirty, h_clean: input.h_clean, systems, price: input.price, memo: input.memo, pdf_url: res.pdfUrl,
      };
      await api.completeRequest(linkReq.id, res.folderUrl, rec); await reload();
      toast('리포트가 저장되었습니다 — 신청이 완료 처리됩니다');
      reset(); onDone('saved');
    } catch (e) { toast('리포트 저장 실패: ' + (e as Error).message + ' — 입력은 유지되니 다시 저장을 눌러 주세요'); }
    finally { setBusy(false); }
  }
  function cancel() { reset(); toast('입력을 취소했습니다'); onDone('cancel'); }

  const banner = linkReq
    ? { cls: 'banner', kind: '신청 건 시공 결과 입력', main: addr, sub: (client.phone ? client.phone + ' — ' : '') + '저장하면 리포트가 관리자 드라이브에 저장되고 이 신청이 완료 처리됩니다' }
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
        <div className="field wide"><label>주소</label><input value={addr} onChange={e => setAddr(e.target.value)} placeholder="예: 인덕원센트럴자이아파트 101동 1203호" autoComplete="street-address" /></div>
        <div className="field"><label>시공기사</label>
          <input value={[me.name, me.phone].filter(Boolean).join(' · ')} readOnly tabIndex={-1} className="ro" title="로그인한 기사 계정으로 고정됩니다" /></div>
        <div className="field wide">
          <div className="two">
            <div><label>배관 재질 <span style={{ fontWeight: 400 }}>(선택)</span></label>
              <select value={mat} onChange={e => setMat(e.target.value)}>{MATERIALS.map(m => <option key={m} value={m}>{m || '선택 안 함'}</option>)}</select></div>
            <div><label>준공연도 <span style={{ fontWeight: 400 }}>(단지 정보)</span></label>
              <input value={builtYear ? builtYear + '년' : '미입력 — 설정 탭 단지 정보'} readOnly tabIndex={-1} className="ro" title="설정 탭의 단지 정보에서 가져옵니다" /></div>
          </div>
        </div>
        <SystemInput name="수도배관" limit="기준 0.5 NTU" on={useS} setOn={setUseS} d={sd} setD={setSd} c={sc} setC={setSc}
          pd={photos.s_dirty} pc={photos.s_clean} pickD={f => pick('s_dirty', f)} pickC={f => pick('s_clean', f)}
          rmD={() => setPhotos(p => ({ ...p, s_dirty: EMPTY }))} rmC={() => setPhotos(p => ({ ...p, s_clean: EMPTY }))} sys="s" />
        <SystemInput name="난방배관" limit="기준 10 NTU" on={useH} setOn={setUseH} d={hd} setD={setHd} c={hc} setC={setHc}
          pd={photos.h_dirty} pc={photos.h_clean} pickD={f => pick('h_dirty', f)} pickC={f => pick('h_clean', f)}
          rmD={() => setPhotos(p => ({ ...p, h_dirty: EMPTY }))} rmC={() => setPhotos(p => ({ ...p, h_clean: EMPTY }))} sys="h" />
        <div className="field wide" style={{ marginTop: 8 }}><label>받은 금액 (원) <span style={{ fontWeight: 400 }}>(선택 — 비우면 신청 가격 {basePrice ? basePrice.toLocaleString('ko-KR') + '원' : '없음'})</span></label>
          <div className="discbtns">
            {DISCOUNTS.map(([k, label, amt]) => (
              <button key={k} type="button" className={'opt' + (disc[k] ? ' on' : '')} aria-pressed={disc[k]} onClick={() => setDisc(d => ({ ...d, [k]: !d[k] }))}>{label} <small>−{amt.toLocaleString('ko-KR')}원</small></button>
            ))}
          </div>
          <input inputMode="numeric" value={price ? Number(price).toLocaleString('ko-KR') : (discTotal && basePrice ? autoPrice.toLocaleString('ko-KR') : '')} onChange={e => setPrice(e.target.value.replace(/\D/g, ''))}
            placeholder={basePrice ? basePrice.toLocaleString('ko-KR') : '예: 250,000'} aria-label="받은 금액" />
          {finalPrice !== null && basePrice > 0 && finalPrice !== basePrice && <p className="note" style={{ margin: '4px 0 0' }}>신청 가격 {basePrice.toLocaleString('ko-KR')}원{discTotal ? ` − 할인 ${discTotal.toLocaleString('ko-KR')}원` : ''} → <b>{finalPrice.toLocaleString('ko-KR')}원</b>으로 매출 집계{price && discTotal ? ' (직접 입력값 우선)' : ''}</p>}</div>
        <div className="field wide" style={{ marginTop: 8 }}><label>비고 <span style={{ fontWeight: 400 }}>(선택)</span></label><input value={memo} onChange={e => setMemo(e.target.value)} placeholder="특이사항" /></div>
        <p className="note">탁도·사진은 선택입니다 — 비워 두면 리포트에 "미측정"으로 표시됩니다</p>
        <button className="btn" onClick={save} disabled={busy}>{busy ? '리포트 저장 중… (사진 전송)' : '시공 완료 · 리포트 저장'}</button>
      </div>
    </section>
  );
}

/* ── 계통 하나(수도/난방)의 입력 블록 ── */
function SystemInput({ name, limit, on, setOn, d, setD, c, setC, pd, pc, pickD, pickC, rmD, rmC, sys }: {
  name: string; limit: string; on: boolean; setOn: (v: boolean) => void;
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
        <b>{name}<small>{limit}</small></b><span className="sp" />
        <label><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} />시공함</label>
      </div>
      {on && <>
        <div className="ntu">
          <div className="d"><label>세정 전 · 녹물 (NTU) <span style={{ fontWeight: 400 }}>(선택)</span></label><input type="number" step="0.001" inputMode="decimal" placeholder="0.000" value={d} onChange={e => setD(e.target.value)} /></div>
          <div className="c"><label>세정 후 (NTU) <span style={{ fontWeight: 400 }}>(선택)</span></label><input type="number" step="0.001" inputMode="decimal" placeholder="0.000" value={c} onChange={e => setC(e.target.value)} /></div>
        </div>
        {res && (
          <div className="sysline">
            {res.standard} · <b style={{ color: res.pass ? 'var(--ok)' : 'var(--danger)' }}>{res.compare}</b>
            {nd !== null && nc !== null && nc > nd && <span className="alert">세정 후 탁도가 녹물 탁도보다 높습니다 — 입력이 바뀌지 않았는지 확인하세요</span>}
          </div>
        )}
        <div className="photos">
          <PhotoBox label="녹물 사진 (선택)" tag="tag-d" tagText="세정 전 · 녹물" ph={pd} onPick={pickD} onRemove={rmD} />
          <PhotoBox label="깨끗해진 물 사진 (선택)" tag="tag-c" tagText="세정 후" ph={pc} onPick={pickC} onRemove={rmC} />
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
        </> : <button className="add" onClick={() => ref.current?.click()}><svg className="ico" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2l1.2-2h6.2l1.2 2h2.2A1.5 1.5 0 0 1 20 8.5V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18z"/><circle cx="12" cy="13" r="3.5"/></svg>사진 촬영 · 선택</button>}
      </div>
    </div>
  );
}
