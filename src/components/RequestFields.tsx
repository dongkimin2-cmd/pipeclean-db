import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { sizeLabels, type ApartmentPublic, type Request, type RequestInput, type SlotStatus } from '../lib/types';

/**
 * 신청 입력 항목 — 공개 신청 페이지(#/apply)와 관리자 신청 추가/수정이 같은 칸을 씀.
 * 구글 폼 "수도난방배관청소 접수"와 동일: 동·호수 · 연락처 · 평형대별 가격 · 받으실 요일 · 받으실 시간.
 * 저장 형식: addr "단지명 103동 804호" · wish "2026-09-15 11:00~13:00" · extras "평형·가격: 25평형(300,000원)"
 */
/** 단지 목록을 못 받았을 때의 기본 단지 */
export const ADDR_PREFIX = (import.meta.env.VITE_ADDR_PREFIX as string | undefined)?.trim() || '인덕원센트럴자이아파트';
/** 단지별 평형·가격 라벨 목록 — 기본값 없음(설정 탭에서 단지마다 입력). 비어 있으면 그 단지는 접수 불가 */
export const sizesOf = (a?: ApartmentPublic | null) => a ? a.sizes.flatMap(sizeLabels) : [];
/** 받으실 시간대 — 21차: 4칸(9·11·13·15시) → 3칸. 서버 public_slot_status·submit_public_request(v14) 와 같아야 함 */
export const TIMES = ['9:00~11:00', '12:00~14:00', '15:00~17:00'];

export interface ReqFields { apt: string; dong: string; ho: string; phone: string; size: string; date: string; time: string; memo: string }
export const EMPTY_FIELDS: ReqFields = { apt: '', dong: '', ho: '', phone: '', size: '', date: '', time: '', memo: '' };
export const MEMO_MAX = 200;

/** 숫자만 받아 000-0000-0000 꼴로 (입력 중에도 하이픈 자동) */
export const maskPhone = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 7) return d.slice(0, 3) + '-' + d.slice(3);
  return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
};
/** 010 뒤 8자리만 받아 "1234-5678" 로 (입력 중에도 하이픈 자동) */
const maskRest = (v: string) => { const d = v.replace(/\D/g, '').slice(0, 8); return d.length <= 4 ? d : d.slice(0, 4) + '-' + d.slice(4); };
/** 저장값 "010-1234-5678" → 뒤 8자리 부분 "1234-5678" (010 이 아닌 옛 번호는 뒤 8자리만 보여 줌) */
const restOf = (full: string) => { const d = full.replace(/\D/g, ''); return maskRest(d.startsWith('010') ? d.slice(3) : d.slice(-8)); };

/**
 * 휴대폰 번호 입력 — "010-" 은 고정, 뒤 8자리만 입력. value/onChange 는 전체 번호("010-1234-5678")
 * 모든 전화번호 입력창(신청·관리자 수정·기사 가입·연락처 등록)이 이 칸을 씀
 */
export function PhoneInput({ value, onChange, autoComplete, ...rest }: { value: string; onChange: (full: string) => void; autoComplete?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const rest8 = restOf(value);
  return (
    <div className="phonewrap">
      <span className="prefix">010-</span>
      <input type="tel" inputMode="numeric" autoComplete={autoComplete ?? 'tel-national'} value={rest8} maxLength={9} placeholder="0000-0000"
        onChange={e => { const r = maskRest(e.target.value); onChange(r ? '010-' + r : ''); }} {...rest} />
    </div>
  );
}
const onlyDigits = (v: string, max: number) => v.replace(/\D/g, '').slice(0, max);
export const isWeekend = (d: string) => { const w = new Date(d + 'T00:00:00').getDay(); return w === 0 || w === 6; };

/** 기존 신청 → 입력 칸 값 (주소·희망일·항목 문자열을 되돌려 읽음). 형식이 다른 옛 건은 빈 칸으로 */
export function parseRequest(r: Request): ReqFields {
  // "단지 103동 804호" 외에 "103동 804"(호 생략)·"103-804"·"103/804" 도 읽음 (구글 폼 자유 입력)
  const m = /^(.*?)\s*(\d{1,4})\s*동\s*(\d{1,4})\s*호?/.exec(r.addr) ?? /^(.*?)\s*(\d{1,4})\s*[-\/]\s*(\d{1,4})\s*(?:호)?\b/.exec(r.addr);
  const w = /^(\d{4}-\d{2}-\d{2})(?:\s+(\S+))?/.exec(r.wish);
  const s = /평형·가격:\s*([^·]+)/.exec(r.extras);
  const size = s ? s[1].trim() : '';
  const mm = /메모:\s*(.+)$/.exec(r.extras);   // 메모는 항목 맨 뒤에 저장됨
  return {
    apt: m ? m[1].trim() : '', dong: m ? m[2] : '', ho: m ? m[3] : '', phone: maskPhone(r.phone),
    size, date: w ? w[1] : '', time: w && TIMES.includes(w[2] ?? '') ? w[2] : '',   // 평형 라벨은 그대로(단지별 목록과 다르면 화면에서 다시 고름)
    memo: mm ? mm[1].trim() : '',
  };
}

/** 입력 칸 검사 — 문제가 있으면 안내 문구, 없으면 null */
export function validateFields(f: ReqFields): string | null {
  if (!f.apt) return '단지(아파트)를 선택하세요';
  if (!f.dong || !f.ho) return '동·호수를 입력하세요';
  const digits = f.phone.replace(/\D/g, '');
  if (digits.length !== 11 || !/^010/.test(digits)) return '연락처 8자리를 모두 입력하세요 (010-0000-0000)';
  if (!f.size) return '평형을 선택하세요 (목록이 없으면 관리자가 설정 탭에서 그 단지의 평형·가격을 등록해야 합니다)';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return '받으실 날짜를 선택하세요';
  if (!f.time) return '받으실 시간을 선택하세요';
  return null;
}

/** 홍보 꼬리표(QR 의 ?src=…) 정리 — 영문·숫자·한글·_-. 만 20자, 없으면 '' */
export function cleanPromo(v: string | undefined | null): string {
  return (v ?? '').trim().replace(/[^\w가-힣.\-]/g, '').slice(0, 20);
}

/** 입력 칸 값 → 저장 형식 */
export function toInput(f: ReqFields, extra?: { keepExtras?: string; promo?: string }): RequestInput {
  const parts = ['평형·가격: ' + f.size];
  // 기존 항목 중 평형·메모가 아닌 것(옛 폼의 문의사항, 홍보 꼬리표 등)은 그대로 유지
  (extra?.keepExtras ?? '').split(' · ').map(s => s.trim()).filter(s => s && !/^(평형·가격|메모):/.test(s)).forEach(s => parts.push(s));
  const promo = cleanPromo(extra?.promo);
  if (promo) parts.push('홍보: ' + promo);   // 홍보물 QR 의 ?src=… 꼬리표 — 어떤 홍보물에서 왔는지
  const memo = f.memo.replace(/\s+/g, ' ').trim().slice(0, MEMO_MAX);
  if (memo) parts.push('메모: ' + memo);   // 기타 불편·문의사항 (맨 뒤)
  return { name: '', phone: f.phone, addr: `${f.apt} ${f.dong}동 ${f.ho}호`, wish: `${f.date} ${f.time}`, extras: parts.join(' · ') };
}

/** 사용 중인 단지 목록 (못 받으면 기본 단지 하나) */
export function useApartments() {
  const [list, setList] = useState<ApartmentPublic[] | null>(null);
  useEffect(() => { api.listApartments().then(l => setList(l.length ? l : [{ name: ADDR_PREFIX, sizes: [] }])).catch(() => setList([{ name: ADDR_PREFIX, sizes: [] }])); }, []);
  return list;
}

/** 고른 날짜의 접수 현황 (주말은 서버에 묻지 않고 바로 막음). apt 를 주면 그 단지 건만 세어 시간대 정원 판단(v18) */
export function useSlotStatus(date: string, apt = '') {
  const [status, setStatus] = useState<SlotStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => {
    setStatus(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    if (isWeekend(date)) { setStatus({ closed: '주말에는 접수할 수 없습니다', capacity: 0, slots: {} }); return; }
    setBusy(true);
    api.getSlotStatus(date, apt)
      .then(setStatus)
      .catch(ex => setStatus({ closed: '접수 현황을 불러오지 못했습니다: ' + (ex as Error).message, capacity: 0, slots: {} }))
      .finally(() => setBusy(false));
  };
  useEffect(refresh, [date, apt]);   // eslint-disable-line react-hooks/exhaustive-deps
  return { status, busy, refresh };
}

/** 앞으로 N일의 날짜 목록 (YYYY-MM-DD, 로컬) */
function nextDays(n: number): string[] {
  const out: string[] = []; const d = new Date(); d.setHours(0, 0, 0, 0);
  for (let i = 0; i < n; i++) { const x = new Date(d); x.setDate(d.getDate() + i); out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`); }
  return out;
}
const WD = ['일', '월', '화', '수', '목', '금', '토'];

/** 접수 불가일(공휴일 + 관리자 접수 중지일 + 기사 부족일(v19 — v21 부터 전체 기사 기준), 오늘부터 60일) — 로그인 없이 읽음(v15). { 'YYYY-MM-DD': 표시 문구 }
 *  기사 부족일은 고객에게 사유 없이 "마감", 관리자 폼(detail)에서만 사유를 덧붙임 */
export function useClosedDays(apt = '', detail = false) {
  const [map, setMap] = useState<Record<string, string>>({});
  useEffect(() => {
    api.publicClosedDays(apt).then(l => setMap(Object.fromEntries(l.map(c => [c.day,
      c.kind === 'holiday' ? '공휴일' + (c.reason ? ' · ' + c.reason : '')
        : c.kind === 'staff' ? '마감' + (detail ? ' · 출동 가능 기사 부족(휴가) 또는 배정할 팀 없음' : '')
        : '접수 중지' + (c.reason ? ' · ' + c.reason : '')])))).catch(() => setMap({}));
  }, [apt, detail]);
  return map;
}

/** 당일·익일 접수 불가 안내(41차 v21 당일 → 45차 v24 2일 후부터) — 시공 시간이 임박한 신청을 막음. 서버 public_slot_status·submit_public_request 와 같은 문구 */
export const SAME_DAY_MSG = '접수는 2일 후 날짜부터 가능합니다 — 다른 날짜를 선택해 주세요';
/** 고객 신청 화면의 가장 빠른 날짜(로컬) = 오늘 + 2일 (45차) */
export const firstApplyDay = () => nextDays(3)[2];
/** 고객 화면에서 날짜가 너무 이른지(오늘·내일) */
export const tooSoon = (d: string) => d < firstApplyDay();

/** 날짜 칩 스트립 — 오늘부터 4주, 주말·공휴일·접수 중지일은 흐리게(고객 화면은 선택 불가). 아래 달력 입력과 같은 값을 씀.
 *  41차: 고객 화면(enforce)은 오늘 칩 선택 불가 → 45차: **오늘·내일 칩 선택 불가**(2일 후부터) — 관리자 폼은 그대로 고를 수 있음 */
export function DateStrip({ value, onChange, enforce, apt = '' }: { value: string; onChange: (d: string) => void; enforce: boolean; apt?: string }) {
  const days = nextDays(28);
  const closedMap = useClosedDays(apt, !enforce);
  const first = firstApplyDay();
  return (
    <div className="datestrip" role="listbox" aria-label="받으실 날짜">
      {days.map((d, i) => {
        const dt = new Date(d + 'T00:00:00'); const wk = isWeekend(d); const same = enforce && d < first; const off = wk || d in closedMap || same;
        const firstOfMonth = i === 0 || dt.getDate() === 1;
        return (
          <button key={d} type="button" className={'day' + (value === d ? ' on' : '') + (off ? ' wk' : '') + (!wk && d in closedMap ? ' closed' : '') + (same ? ' sameday' : '')} disabled={enforce && off}
            title={closedMap[d] ?? (same ? '접수는 2일 후부터' : undefined)} onClick={() => onChange(d)} role="option" aria-selected={value === d} aria-label={d}>
            <span className="wd">{WD[dt.getDay()]}</span>
            <span className="dn">{dt.getDate()}</span>
            <span className="mo">{firstOfMonth ? `${dt.getMonth() + 1}월` : ''}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * 입력 칸 묶음. enforce=true(고객 신청) 면 주말·마감 시간대를 고를 수 없고,
 * false(관리자) 면 현황만 보여 주고 선택은 막지 않음(예외 처리는 관리자 몫)
 * section: 'unit' = 단지·동호·연락처·평형·메모 / 'schedule' = 날짜·시간 / 생략 = 전부(관리자 폼)
 * aptLocked: 홈에서 고른 단지를 카드로 고정 표시(변경 버튼으로 해제)
 */
export default function RequestFields({ f, setF, status, statusBusy, enforce, autoFocus, section, aptLocked, onUnlockApt }: {
  f: ReqFields; setF: (f: ReqFields) => void; status: SlotStatus | null; statusBusy: boolean; enforce: boolean; autoFocus?: boolean;
  section?: 'unit' | 'schedule'; aptLocked?: boolean; onUnlockApt?: () => void;
}) {
  const dateRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof ReqFields, v: string) => setF({ ...f, [k]: v });
  const apts = useApartments();
  const names = (apts ?? []).map(a => a.name);
  const sizes = sizesOf(apts?.find(a => a.name === f.apt));
  // 단지 목록이 오면 한 번에 정리(21차: 예전엔 단지 자동 선택과 평형 해제가 별도 effect 로 같은 f 를 덮어써 단지가 지워지고 "단지를 선택하세요" 로 수정이 막혔음)
  //  - 단지가 하나뿐이면 그 단지로(빈 값·목록에 없는 옛 표기 "인덕원센트럴자이" 등도 그 단지로 맞춤)
  //  - 고른 단지의 목록에 없는 평형이 선택돼 있으면(단지 변경·옛 건) 해제
  useEffect(() => {
    if (!apts) return;
    const next = { ...f };
    if (apts.length === 1 && next.apt !== apts[0].name) next.apt = apts[0].name;
    const sz = sizesOf(apts.find(a => a.name === next.apt));
    if (next.size && !sz.includes(next.size)) next.size = '';
    if (next.apt !== f.apt || next.size !== f.size) setF(next);
  }, [apts, f.apt]);   // eslint-disable-line react-hooks/exhaustive-deps
  // 41차 → 45차: 고객 화면에서 오늘·내일(또는 지난 날짜)을 고르면 서버 응답과 무관하게 접수 불가로 표시(v24 SQL 실행 전에도 막힘)
  if (enforce && status && !status.closed && /^\d{4}-\d{2}-\d{2}$/.test(f.date) && tooSoon(f.date)) status = { ...status, closed: SAME_DAY_MSG, same_day: true };
  const full = (t: string) => !!status && !status.closed && ((status.slots[t] ?? 0) >= status.capacity || !!status.no_team?.includes(t));   // v24(45차): 배정할 팀이 없는 시간대도 "마감" 
  const slotOff = (t: string) => status?.closed_slots?.[t] ?? null;   // v22: 그 시간대만 접수 중지(사유)
  const left = (t: string) => status && !status.closed ? Math.max(0, status.capacity - (status.slots[t] ?? 0)) : null;
  const blocked = (t: string) => enforce && (!!status?.closed || full(t) || !!slotOff(t));
  // 고객 화면: 꽉 찬 시간대가 선택돼 있으면 해제
  useEffect(() => { if (enforce && f.time && blocked(f.time)) set('time', ''); }, [status]);   // eslint-disable-line react-hooks/exhaustive-deps

  function openPicker() {
    const el = dateRef.current; if (!el) return;
    try { (el as HTMLInputElement & { showPicker?: () => void }).showPicker?.(); } catch { /* 지원 안 하는 브라우저는 기본 달력 아이콘 사용 */ }
  }
  const sizeChip = (s: string) => { const m = /^(.*?)\((.+)\)$/.exec(s); return m ? <><span>{m[1]}</span><small>{m[2]}</small></> : <span>{s}</span>; };

  const unit = (
    <>
      <div className="field">
        {aptLocked && f.apt
          ? <div className="card aptlock">
              <div><div className="kicker">선택한 단지</div><div className="name">{f.apt}</div><div className="sub">{sizes.length ? '접수 중' : '평형·가격 등록 전'}</div></div>
              {onUnlockApt && names.length > 1 && <button type="button" className="btn sm ghost" onClick={onUnlockApt}>변경</button>}
            </div>
          : <>
              <label>아파트 <span className="req-mark">*</span></label>
              {!apts ? <div className="prefix-line">단지 목록 불러오는 중…</div>
                : apts.length > 1 || (f.apt && !names.includes(f.apt))
                  ? <select className="aptsel" value={f.apt} onChange={e => set('apt', e.target.value)} aria-label="아파트">
                      <option value="">아파트를 선택하세요</option>
                      {(f.apt && !names.includes(f.apt) ? [f.apt, ...names] : names).map(a => <option key={a} value={a}>{a}</option>)}
                    </select>
                  : <div className="prefix-line">{apts[0].name}</div>}
            </>}
      </div>
      <div className="field">
        <label>동·호수 <span className="req-mark">*</span></label>
        <div className="unitwrap">
          <input className="dong" inputMode="numeric" pattern="[0-9]*" value={f.dong} onChange={e => set('dong', onlyDigits(e.target.value, 4))} autoComplete="off" autoFocus={autoFocus} aria-label="동" placeholder="103" />
          <span className="unit">동</span>
          <input className="ho" inputMode="numeric" pattern="[0-9]*" value={f.ho} onChange={e => set('ho', onlyDigits(e.target.value, 4))} autoComplete="off" aria-label="호" placeholder="804" />
          <span className="unit">호</span>
        </div>
      </div>
      <div className="field">
        <label>연락처 <span className="req-mark">*</span></label>
        <PhoneInput value={f.phone} onChange={v => set('phone', v)} />
      </div>
      <fieldset className="field opts">
        <legend>평형 · 가격 <span className="req-mark">*</span></legend>
        {!f.apt && apts && apts.length > 1 && <p className="note" style={{ marginTop: 0 }}>아파트를 먼저 선택하면 그 단지의 평형·가격이 표시됩니다</p>}
        {f.apt && apts && !sizes.length && <p className="note" style={{ marginTop: 0 }}>이 단지의 평형·가격이 아직 등록되지 않았습니다. {enforce ? '전화로 문의해 주세요.' : '설정 탭에서 등록하세요.'}</p>}
        <div className="optgrid">
          {(f.apt ? sizes : []).map(s => (
            <label key={s} className={'opt' + (f.size === s ? ' on' : '')}>
              <input type="radio" name="size" value={s} checked={f.size === s} onChange={() => set('size', s)} />{sizeChip(s)}
            </label>
          ))}
        </div>
        {f.apt && sizes.length > 0 && <p className="note">이 단지에 등록된 평형·가격만 표시됩니다</p>}
      </fieldset>
    </>
  );
  const memo = (
    <div className="field">
      <label>추가 요청 및 문의사항 <span className="note" style={{ display: 'inline', fontWeight: 500 }}>(선택, {MEMO_MAX}자 이내)</span></label>
      <textarea value={f.memo} onChange={e => set('memo', e.target.value.slice(0, MEMO_MAX))} rows={3} maxLength={MEMO_MAX} placeholder="예: 온수가 잘 안 나와요, 방문 전 전화 주세요" />
    </div>
  );
  const schedule = (
    <>
      <div className="field">
        <label>받으실 날짜 <span className="req-mark">*</span></label>
        <DateStrip value={f.date} onChange={d => set('date', d)} enforce={enforce} apt={f.apt} />
        {/* 달력에서만 고르게: 키보드 입력·붙여넣기 차단, 칸을 누르면 달력 열기 */}
        <div className="datewrap">
          <span className="lbl">다른 날짜</span>
          <input ref={dateRef} type="date" value={f.date} min={enforce ? firstApplyDay() : undefined} onChange={e => set('date', e.target.value)} aria-label="날짜 직접 선택"
            onKeyDown={e => { if (!['Tab', 'Escape', 'Enter', ' '].includes(e.key)) e.preventDefault(); if (e.key === 'Enter' || e.key === ' ') openPicker(); }}
            onPaste={e => e.preventDefault()} onClick={openPicker} />
        </div>
        {status?.closed
          ? <div className="slot-closed">{status.closed}{!enforce && status.short_staff && ' (출동 가능 기사 부족 — 휴가)'}{!enforce && status.no_team_day && ' (배정할 출동 팀이 없음 — 휴가·다른 단지 일정)'}{!enforce && ' — 관리자는 그대로 저장할 수 있습니다'}</div>
          : <p className="note">{enforce ? '오늘·내일·' : ''}주말·공휴일·회색 날짜는 접수할 수 없습니다 · 시간대당 최대 {status?.capacity ?? 1}세대{!enforce && status?.closed_slots && Object.keys(status.closed_slots).length > 0 && ` · 접수 중지 시간대 ${Object.keys(status.closed_slots).join(', ')} (관리자는 그대로 저장 가능)`}{!enforce && !!status?.no_team?.length && ` · 배정할 팀 없음 ${status.no_team.join(', ')} (신청 페이지는 마감, 관리자는 저장 가능)`}</p>}
      </div>
      <fieldset className="field opts">
        <legend>받으실 시간 <span className="req-mark">*</span>{statusBusy && <span className="note" style={{ display: 'inline', marginLeft: 6 }}>현황 확인 중…</span>}</legend>
        <div className="optgrid two">
          {TIMES.map(t => {
            const off = blocked(t); const isFull = !!status?.closed || full(t); const so = slotOff(t);
            return (
              <label key={t} className={'opt' + (f.time === t ? ' on' : '') + (off ? ' off' : '') + (so ? ' slotoff' : '')} title={so ?? undefined}>
                <input type="radio" name="time" value={t} checked={f.time === t} disabled={off} onChange={() => set('time', t)} />
                <span>{t}</span>
                {status && !status.closed && <span className={'slot-tag' + (isFull || so ? ' full' : '')}>{so ? (/마감/.test(so) ? '마감' : '중지') : isFull ? '마감' : status.capacity === 1 ? '가능' : `잔여 ${left(t)}`}</span>}
              </label>
            );
          })}
        </div>
      </fieldset>
    </>
  );

  if (section === 'unit') return <>{unit}{memo}</>;
  if (section === 'schedule') return schedule;
  return <>{unit}{schedule}{memo}</>;
}
