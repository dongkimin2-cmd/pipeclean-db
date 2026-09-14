import { useEffect, useState, type FormEvent } from 'react';
import { api, isMock } from '../api';
import { fmtPhone, today } from '../lib/format';
import type { SlotStatus } from '../lib/types';

/**
 * 공개 신청 페이지 (#/apply) — 로그인 없이 누구나 접수.
 * 항목은 구글 폼 "수도난방배관청소 접수"와 동일: 동*호수 · 연락처 · 평형대별 가격 · 받으실 요일 · 받으실 시간.
 * 저장 형식도 폼 웹훅(apps-script.gs)과 같게 맞춤 → 주소 "단지명 101동 1001호", 희망일 "2026-09-15 11:00~13:00", 항목 "평형·가격: 25평형(300,000원)"
 * 접수 규칙: 주말·공휴일 제외(서버 holidays 표) · 시간대별 최대 2건 — 날짜를 고르면 서버에서 현황을 받아 꽉 찬 시간대는 비활성화
 */
const ADDR_PREFIX = (import.meta.env.VITE_ADDR_PREFIX as string | undefined)?.trim() || '인덕원센트럴자이아파트';
const FORM_TITLE = '수도난방배관청소 접수';
const COMPANY = '(주)홈케어 깨끗한집';
const SIZES = ['17평형(268,000원)', '21평형(284,000원)', '25평형(300,000원)', '30평형(320,000원)', '35평형(340,000원)', '40평형(360,000원)', '45평형(380,000원)'];
const TIMES = ['9:00~11:00', '11:00~13:00', '13:00~15:00', '15:00~17:00'];
const isWeekend = (d: string) => { const w = new Date(d + 'T00:00:00').getDay(); return w === 0 || w === 6; };

export default function Apply() {
  const [unit, setUnit] = useState('');
  const [phone, setPhone] = useState('');
  const [size, setSize] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [trap, setTrap] = useState('');       // 봇 방지용 숨은 칸 — 사람은 비워 둠
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ addr: string; phone: string; wish: string; size: string } | null>(null);
  const [status, setStatus] = useState<SlotStatus | null>(null);   // 고른 날짜의 접수 현황
  const [statusBusy, setStatusBusy] = useState(false);

  // 날짜를 고르면 그 날의 시간대별 접수 건수를 받아 온다 (주말은 서버에 묻지 않고 바로 막음)
  useEffect(() => {
    setStatus(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    if (isWeekend(date)) { setStatus({ closed: '주말에는 접수할 수 없습니다', capacity: 0, slots: {} }); return; }
    let alive = true; setStatusBusy(true);
    api.getSlotStatus(date)
      .then(st => { if (alive) setStatus(st); })
      .catch(ex => { if (alive) setStatus({ closed: '접수 현황을 불러오지 못했습니다: ' + (ex as Error).message, capacity: 0, slots: {} }); })
      .finally(() => { if (alive) setStatusBusy(false); });
    return () => { alive = false; };
  }, [date]);
  const slotFull = (t: string) => !!status && !status.closed && (status.slots[t] ?? 0) >= status.capacity;
  const slotLeft = (t: string) => status && !status.closed ? Math.max(0, status.capacity - (status.slots[t] ?? 0)) : null;
  // 꽉 찬 시간대가 선택돼 있으면 해제
  useEffect(() => { if (time && (status?.closed || slotFull(time))) setTime(''); }, [status]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null);
    if (trap) return;
    const u = unit.replace(/\s+/g, ' ').trim();
    if (!/\d+\s*동/.test(u)) return setErr('동·호수를 입력하세요 (예: 101동 1001호)');
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 9 || digits.length > 11) return setErr('연락처(휴대폰 번호)를 확인하세요');
    if (!size) return setErr('평형을 선택하세요');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setErr('받으실 날짜를 선택하세요');
    if (date < today()) return setErr('오늘 이후 날짜를 선택하세요');
    if (status?.closed) return setErr(status.closed);
    if (!time) return setErr('받으실 시간을 선택하세요');
    if (slotFull(time)) return setErr(`${time}는 접수가 마감되었습니다. 다른 시간대를 선택해 주세요`);
    const input = { name: '', phone: fmtPhone(digits), addr: (ADDR_PREFIX + ' ' + u).trim(), wish: `${date} ${time}`, extras: '평형·가격: ' + size };
    setBusy(true);
    try {
      await api.submitPublicRequest(input);
      setDone({ addr: input.addr, phone: input.phone, wish: input.wish, size });
      window.scrollTo(0, 0);
    } catch (ex) {
      const m = (ex as Error).message;
      setErr(/fetch|network/i.test(m) ? '연결에 실패했습니다. 잠시 후 다시 시도해 주세요' : m);
      // 마감·휴일 오류면 현황을 다시 받아 화면에 반영
      if (/마감|접수할 수 없/.test(m)) api.getSlotStatus(date).then(setStatus).catch(() => {});
    } finally { setBusy(false); }
  }
  function reset() { setUnit(''); setPhone(''); setSize(''); setDate(''); setTime(''); setErr(null); setDone(null); setStatus(null); }

  if (done) {
    return (
      <div className="card applyform">
        <div className="apply-done">
          <div className="ok">✓</div>
          <h2>접수되었습니다</h2>
          <p>담당 기사가 확인 후 연락드립니다.</p>
        </div>
        <dl className="apply-sum">
          <dt>주소</dt><dd>{done.addr}</dd>
          <dt>연락처</dt><dd>{done.phone}</dd>
          <dt>평형·가격</dt><dd>{done.size}</dd>
          <dt>희망 일시</dt><dd>{done.wish}</dd>
        </dl>
        <button className="btn ghost" type="button" onClick={reset} style={{ marginTop: 14 }}>다른 세대 추가 접수</button>
      </div>
    );
  }

  return (
    <form className="card applyform" onSubmit={submit} noValidate>
      <div className="apply-head">
        <h2>{FORM_TITLE}</h2>
        <div className="co">{COMPANY}</div>
        <p className="note">국가에너지효율복원사업 프로젝트 선정 · 용인시장 표창 · 특허기술 보유 · 영업배상책임보험 1억원 가입</p>
      </div>
      {isMock && <p className="note" style={{ margin: '0 0 12px' }}>목업 모드 — 서버에 저장되지 않습니다</p>}

      <div className="field">
        <label>동*호수 <span className="req-mark">*</span></label>
        <div className="unitwrap">
          <span className="prefix">{ADDR_PREFIX}</span>
          <input value={unit} onChange={e => setUnit(e.target.value)} placeholder="예: 101동 1001호" autoComplete="off" autoFocus />
        </div>
      </div>
      <div className="field">
        <label>연락처 <span className="req-mark">*</span></label>
        <input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="010-0000-0000" />
      </div>
      <fieldset className="field opts">
        <legend>수도난방배관청소 평형대별 가격 <span className="req-mark">*</span></legend>
        {SIZES.map(s => (
          <label key={s} className={'opt' + (size === s ? ' on' : '')}>
            <input type="radio" name="size" value={s} checked={size === s} onChange={() => setSize(s)} /><span>{s}</span>
          </label>
        ))}
      </fieldset>
      <div className="field">
        <label>수도난방배관 청소 받으실 요일 <span className="req-mark">*</span></label>
        <input type="date" value={date} min={today()} onChange={e => setDate(e.target.value)} />
        {status?.closed
          ? <div className="slot-closed">{status.closed}</div>
          : <p className="note">주말·공휴일은 접수할 수 없습니다. 시간대마다 최대 {status?.capacity ?? 2}건까지 접수됩니다.</p>}
      </div>
      <fieldset className="field opts">
        <legend>수도난방배관 청소 받으실 시간 <span className="req-mark">*</span>{statusBusy && <span className="note" style={{ display: 'inline', marginLeft: 6 }}>현황 확인 중…</span>}</legend>
        {TIMES.map(t => {
          const off = !!status?.closed || slotFull(t); const left = slotLeft(t);
          return (
            <label key={t} className={'opt' + (time === t ? ' on' : '') + (off ? ' off' : '')}>
              <input type="radio" name="time" value={t} checked={time === t} disabled={off} onChange={() => setTime(t)} />
              <span>{t}</span>
              {status && !status.closed && <span className={'slot-tag' + (off ? ' full' : '')}>{off ? '마감' : `잔여 ${left}건`}</span>}
            </label>
          );
        })}
      </fieldset>
      <div className="trap" aria-hidden="true"><input tabIndex={-1} autoComplete="off" value={trap} onChange={e => setTrap(e.target.value)} /></div>

      {err && <div className="err">{err}</div>}
      <button className="btn" type="submit" disabled={busy}>{busy ? '접수 중…' : '접수하기'}</button>
      <p className="note" style={{ textAlign: 'center' }}>* 표시는 필수 항목입니다. 접수 후 담당 기사가 연락드립니다.</p>
    </form>
  );
}
