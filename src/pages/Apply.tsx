import { useEffect, useState, type FormEvent } from 'react';
import { api, isMock } from '../api';
import RequestFields, { EMPTY_FIELDS, SAME_DAY_MSG, cleanPromo, toInput, tooSoon, useApartments, useSlotStatus, validateFields, type ReqFields } from '../components/RequestFields';
import { CheckIcon } from '../components/Logo';
import { go, useHash } from '../lib/router';
import { notifyNewRequest } from '../lib/google';

/**
 * 공개 신청 페이지 (#/apply) — 로그인 없이 누구나 접수. 입력 칸은 components/RequestFields (관리자 추가/수정과 공용)
 * 3단계: 1 세대(단지·동호·연락처·평형·메모) → 2 일정(날짜·시간) → 3 확인 → 접수
 * 접수 규칙: 오늘·내일 제외(45차 — 2일 후 날짜부터, 서버 v24. 41차는 익일부터였음) · 주말·공휴일 제외(서버 holidays 표) · 시간대별 최대 1건(서버 slot_capacity, v12) — 날짜를 고르면 서버에서 현황을 받아 꽉 찬 시간대는 비활성화
 * 주소 꼬리표: ?apt=단지명 (홈 단지 카드에서 옴 — 단지 고정) · ?src=홍보물 (QR — 항목에 "홍보: …")
 */
const FORM_TITLE = '세정 신청';
const COMPANY = '(주)홈케어 깨끗한집';
const STEPS = ['세대', '일정', '확인'];

/** 1단계 검사(세대 정보만) */
function validateUnit(f: ReqFields): string | null {
  if (!f.apt) return '단지(아파트)를 선택하세요';
  if (!f.dong || !f.ho) return '동·호수를 입력하세요';
  const digits = f.phone.replace(/\D/g, '');
  if (digits.length !== 11 || !/^010/.test(digits)) return '연락처 8자리를 모두 입력하세요 (010-0000-0000)';
  if (!f.size) return '평형을 선택하세요 (목록이 없으면 관리자가 설정 탭에서 그 단지의 평형·가격을 등록해야 합니다)';
  return null;
}

export default function Apply() {
  const { query } = useHash();
  const promo = cleanPromo(query.src);   // 홍보물 QR: #/apply?src=elevator → 항목에 "홍보: elevator"
  const aptFromHome = (query.apt ?? '').trim();
  const apts = useApartments();
  const [f, setF] = useState<ReqFields>({ ...EMPTY_FIELDS, apt: aptFromHome });
  const [aptLocked, setAptLocked] = useState(!!aptFromHome);
  const [step, setStep] = useState(0);
  const [trap, setTrap] = useState('');       // 봇 방지용 숨은 칸 — 사람은 비워 둠
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ addr: string; phone: string; wish: string; size: string } | null>(null);
  const { status, busy: statusBusy, refresh } = useSlotStatus(f.date, f.apt);
  const slotFull = (t: string) => !!status && !status.closed && ((status.slots[t] ?? 0) >= status.capacity || !!status.no_team?.includes(t));   // v24: 배정할 팀 없는 시간대도 마감
  useEffect(() => { setErr(null); }, [f]);   // 입력을 고치면 안내문은 지움
  // 홈에서 넘어온 단지가 목록에 없으면(중지·오타) 고정 해제하고 직접 고르게
  useEffect(() => { if (apts && aptFromHome && !apts.some(a => a.name === aptFromHome)) { setAptLocked(false); setF(x => ({ ...x, apt: '' })); } }, [apts, aptFromHome]);

  function next() {
    setErr(null);
    if (step === 0) { const v = validateUnit(f); if (v) return setErr(v); }
    if (step === 1) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return setErr('받으실 날짜를 선택하세요');
      if (tooSoon(f.date)) return setErr(SAME_DAY_MSG);   // 41차 → 45차(v24): 2일 후부터
      if (status?.closed) return setErr(status.closed);
      if (!f.time) return setErr('받으실 시간을 선택하세요');
      if (slotFull(f.time)) return setErr(`${f.time}는 접수가 마감되었습니다. 다른 시간대를 선택해 주세요`);
    }
    setStep(s => s + 1); window.scrollTo(0, 0);
  }
  function back() { setErr(null); if (step === 0) go('/'); else { setStep(s => s - 1); window.scrollTo(0, 0); } }

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null);
    if (trap) return;
    if (step < 2) return next();
    const v = validateFields(f); if (v) return setErr(v);
    if (tooSoon(f.date)) return setErr(SAME_DAY_MSG);   // 41차 → 45차(v24): 2일 후부터
    if (status?.closed) return setErr(status.closed);
    if (slotFull(f.time)) return setErr(`${f.time}는 접수가 마감되었습니다. 다른 시간대를 선택해 주세요`);
    const input = toInput(f, { promo });
    setBusy(true);
    try {
      const id = await api.submitPublicRequest(input);
      // 관리자 신규 신청 알림 메일 (실패해도 접수는 완료). 30차부터 신청 목록은 시트에 저장하지 않음
      notifyNewRequest({ id, submitted_at: new Date().toISOString(), status: '신규', addr: input.addr, phone: input.phone, wish: input.wish, extras: input.extras, source: 'web' });
      setDone({ addr: input.addr, phone: input.phone, wish: input.wish, size: f.size });
      window.scrollTo(0, 0);
    } catch (ex) {
      const m = (ex as Error).message;
      setErr(/fetch|network/i.test(m) ? '연결에 실패했습니다. 잠시 후 다시 시도해 주세요' : m);
      if (/마감|접수할 수 없/.test(m)) { refresh(); setStep(1); }   // 마감·휴일 오류면 현황을 다시 받아 일정 단계로
    } finally { setBusy(false); }
  }
  function reset() { setF({ ...EMPTY_FIELDS, apt: f.apt }); setErr(null); setDone(null); setStep(0); }

  if (done) {
    return (
      <div className="card applyform">
        <div className="apply-done">
          <div className="ok"><CheckIcon size={30} stroke="#fff" width={3} /></div>
          <h2>접수되었습니다</h2>
          <p>아래 내용으로 접수가 완료되었습니다. 희망 일시에 방문합니다.</p>
        </div>
        <dl className="apply-sum">
          <dt>주소</dt><dd>{done.addr}</dd>
          <dt>연락처</dt><dd>{done.phone}</dd>
          <dt>평형·가격</dt><dd>{done.size}</dd>
          <dt>희망 일시</dt><dd>{done.wish}</dd>
        </dl>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
          <button className="btn" type="button" onClick={() => go('/')}>처음 화면으로</button>
          <button className="btn ghost" type="button" onClick={reset}>다른 세대 추가 접수</button>
        </div>
      </div>
    );
  }

  const wishLabel = f.date ? `${Number(f.date.slice(5, 7))}월 ${Number(f.date.slice(8, 10))}일 ${f.time}` : '';
  return (
    <form className="applyform" onSubmit={submit} noValidate>
      <div className="apply-head">
        <div className="row" style={{ gap: 8 }}><button type="button" className="linkbtn" onClick={back} aria-label="이전" style={{ textDecoration: 'none', fontSize: 22, lineHeight: 1 }}>‹</button><h2>{FORM_TITLE}</h2></div>
        <span className="co">{COMPANY}</span>
      </div>
      <div className="stepper">
        {STEPS.map((s, i) => (
          <span key={s} style={{ display: 'contents' }}>
            {i > 0 && <span className="stepline" />}
            <span className={'step' + (i === step ? ' on' : i < step ? ' done' : '')}><span className="n">{i < step ? <CheckIcon size={13} stroke="#fff" width={3} /> : i + 1}</span>{s}</span>
          </span>
        ))}
      </div>
      {isMock && <p className="note" style={{ margin: '0 0 12px' }}>목업 모드 — 서버에 저장되지 않습니다</p>}

      {step === 0 && (
        <div className="card">
          <RequestFields f={f} setF={setF} status={status} statusBusy={statusBusy} enforce autoFocus section="unit" aptLocked={aptLocked} onUnlockApt={() => setAptLocked(false)} />
        </div>
      )}
      {step === 1 && (
        <>
          <div className="card aptlock" style={{ display: 'block' }}>
            <div className="kicker" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>세대 정보 <CheckIcon size={12} stroke="#12A04A" width={3} /></div>
            <div className="name" style={{ fontSize: 16 }}>{f.apt} {f.dong}동 {f.ho}호</div>
            <div className="sub">{f.phone} · {f.size}</div>
          </div>
          <div className="card">
            <RequestFields f={f} setF={setF} status={status} statusBusy={statusBusy} enforce section="schedule" />
          </div>
        </>
      )}
      {step === 2 && (
        <div className="card">
          <h3>신청 내용 확인</h3>
          <dl className="confirm-list">
            <dt>단지</dt><dd>{f.apt}</dd>
            <dt>동·호수</dt><dd>{f.dong}동 {f.ho}호</dd>
            <dt>연락처</dt><dd>{f.phone}</dd>
            <dt>평형·가격</dt><dd>{f.size}</dd>
            <dt>희망 일시</dt><dd>{f.date} {f.time}</dd>
            {f.memo && <><dt>추가 요청</dt><dd>{f.memo}</dd></>}
          </dl>
          <p className="note" style={{ marginTop: 12 }}>내용을 고치려면 ‹ 로 돌아가세요.</p>
        </div>
      )}
      <div className="trap" aria-hidden="true"><input tabIndex={-1} autoComplete="off" value={trap} onChange={e => setTrap(e.target.value)} /></div>

      <div className="bottombar">
        {err && <div className="err">{err}</div>}
        {step === 1 && f.date && f.time && <div className="sumbox"><b>{f.dong}동 {f.ho}호 · {f.size}</b><br />{wishLabel}</div>}
        <button className="btn" type="submit" disabled={busy}>{step === 0 ? '다음 · 날짜와 시간 선택 ›' : step === 1 ? '다음 · 내용 확인 ›' : busy ? '접수 중…' : '접수하기'}</button>
      </div>
    </form>
  );
}
