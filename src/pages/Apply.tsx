import { useState, type FormEvent } from 'react';
import { api, isMock } from '../api';
import RequestFields, { EMPTY_FIELDS, cleanPromo, toInput, useSlotStatus, validateFields, type ReqFields } from '../components/RequestFields';
import { today } from '../lib/format';
import { useHash } from '../lib/router';
import { syncRequests } from '../lib/google';

/**
 * 공개 신청 페이지 (#/apply) — 로그인 없이 누구나 접수. 입력 칸은 components/RequestFields (관리자 추가/수정과 공용)
 * 접수 규칙: 주말·공휴일 제외(서버 holidays 표) · 시간대별 최대 2건 — 날짜를 고르면 서버에서 현황을 받아 꽉 찬 시간대는 비활성화
 */
const FORM_TITLE = '수도난방배관청소 접수';
const COMPANY = '(주)홈케어 깨끗한집';

export default function Apply() {
  const { query } = useHash();
  const promo = cleanPromo(query.src);   // 홍보물 QR: #/apply?src=elevator → 항목에 "홍보: elevator"
  const [f, setF] = useState<ReqFields>(EMPTY_FIELDS);
  const [trap, setTrap] = useState('');       // 봇 방지용 숨은 칸 — 사람은 비워 둠
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ addr: string; phone: string; wish: string; size: string } | null>(null);
  const { status, busy: statusBusy, refresh } = useSlotStatus(f.date);
  const slotFull = (t: string) => !!status && !status.closed && (status.slots[t] ?? 0) >= status.capacity;

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null);
    if (trap) return;
    const v = validateFields(f); if (v) return setErr(v);
    if (f.date < today()) return setErr('오늘 이후 날짜를 선택하세요');
    if (status?.closed) return setErr(status.closed);
    if (slotFull(f.time)) return setErr(`${f.time}는 접수가 마감되었습니다. 다른 시간대를 선택해 주세요`);
    const input = toInput(f, { promo });
    setBusy(true);
    try {
      const id = await api.submitPublicRequest(input);
      // 구글 '신청 목록' 시트에도 한 줄 (실패해도 접수는 완료 — 관리자 설정의 '시트 동기화'로 보완)
      void syncRequests([{ id, submitted_at: new Date().toISOString(), status: '신규', addr: input.addr, phone: input.phone, wish: input.wish, extras: input.extras, source: 'web' }]);
      setDone({ addr: input.addr, phone: input.phone, wish: input.wish, size: f.size });
      window.scrollTo(0, 0);
    } catch (ex) {
      const m = (ex as Error).message;
      setErr(/fetch|network/i.test(m) ? '연결에 실패했습니다. 잠시 후 다시 시도해 주세요' : m);
      if (/마감|접수할 수 없/.test(m)) refresh();   // 마감·휴일 오류면 현황을 다시 받아 화면에 반영
    } finally { setBusy(false); }
  }
  function reset() { setF(EMPTY_FIELDS); setErr(null); setDone(null); }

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

      <RequestFields f={f} setF={setF} status={status} statusBusy={statusBusy} enforce autoFocus />
      <div className="trap" aria-hidden="true"><input tabIndex={-1} autoComplete="off" value={trap} onChange={e => setTrap(e.target.value)} /></div>

      {err && <div className="err">{err}</div>}
      <button className="btn" type="submit" disabled={busy}>{busy ? '접수 중…' : '접수하기'}</button>
      <p className="note" style={{ textAlign: 'center' }}>* 표시는 필수 항목입니다. 접수 후 담당 기사가 연락드립니다.</p>
    </form>
  );
}
