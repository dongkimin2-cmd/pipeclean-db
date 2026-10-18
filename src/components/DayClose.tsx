/** 날짜별·시간대별 접수 중지 — 단지 선택 창 (v20, 40차 · v22, 43차). 신청 목록 격자의 날짜 박스(하루 전체) 또는 빈 시간대 칸(그 시간대만)을 누르면 열림.
 *  slot 을 주면 그 시간대만 막고(rows 도 그 시간대 줄만), "이 시간대로 신청 추가" 버튼(onAdd)이 같이 보임.
 *  "전체 단지" 를 체크하면 모든 단지가 그 날 접수 불가, 단지만 체크하면 그 단지만 막고 나머지는 그대로 받음(예: 인덕원은 막고 송파삼성래미안은 열어 둠).
 *  체크를 모두 풀고 저장하면 그 날 접수를 다시 받음. 이미 잡힌 신청은 그대로 남음 */
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { fmtWish } from '../lib/format';
import type { ClosedDay } from '../lib/types';

/** 화면에 쓰는 짧은 단지명 ("인덕원센트럴자이아파트" → "인덕원센트럴자이") */
export const shortApt = (name: string) => name.replace(/아파트$/, '');
/** 접수 중지 범위 표시 — '' = 전체 단지 */
export const scopeLabel = (apt?: string) => apt ? shortApt(apt) : '전체 단지';

/** 시간대 짧은 표기 "12:00~14:00" → "12~14시" */
export const shortSlot = (t: string) => t.replace(/^(\d{1,2}):00~(\d{1,2}):00$/, '$1~$2시');

export function DayCloseSheet({ day, slot = '', rows, apts, pending, onClose, onSaved, onAdd }: {
  day: string;
  slot?: string;                        // v22: '' = 하루 전체, 시간대 = 그 시간대만
  onAdd?: () => void;                   // v22: 시간대 창에서 "이 시간대로 신청 추가"(관리자 수동 추가 폼 열기)
  rows: ClosedDay[];                    // 그 날의 접수 중지 줄(전체 단지 '' + 단지별)
  apts: string[];                       // 고를 수 있는 단지(접수 중인 등록 단지)
  pending: (apt: string) => number;     // 그 날 이미 잡힌 미완료 신청 수 ('' = 전체)
  onClose: () => void;
  onSaved: (msg: string) => void | Promise<void>;
}) {
  const cur = rows.map(r => r.apt ?? '');
  const names = Array.from(new Set([...apts, ...cur.filter(Boolean)]));   // 지금은 목록에 없는(중지·삭제된) 단지의 중지 줄도 풀 수 있게
  const [all, setAll] = useState(cur.includes(''));
  const [sel, setSel] = useState<Set<string>>(new Set(cur.filter(Boolean)));
  const [reason, setReason] = useState(rows.find(r => r.reason)?.reason ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const label = fmtWish(day) + (slot ? ' ' + shortSlot(slot) : '');
  const target = all ? [''] : names.filter(n => sel.has(n));
  const key = (l: string[]) => JSON.stringify(l);   // [''](전체 단지)와 [](중지 없음)를 구분
  const changed = key(target) !== key(cur.includes('') ? [''] : names.filter(n => cur.includes(n)))
    || (target.length > 0 && rows.some(r => r.reason !== reason.trim()));
  const flip = (n: string) => setSel(s => { const x = new Set(s); if (x.has(n)) x.delete(n); else x.add(n); return x; });
  const total = pending('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !changed) return;
    setBusy(true); setErr('');
    try {
      for (const a of cur) if (!target.includes(a)) await api.removeClosedDay(day, a, slot);
      for (const a of target) await api.addClosedDay(day, reason.trim(), a, slot);
      await onSaved(!target.length ? `${label} 접수를 다시 받습니다`
        : all ? `${label} 전체 단지 접수를 중지했습니다`
        : `${label} 접수 중지 — ${target.map(shortApt).join(', ')}${names.length > target.length ? ' (다른 단지는 접수 받음)' : ''}`);
    } catch (ex) { setErr('저장 실패: ' + (ex as Error).message); setBusy(false); }
  }

  return (
    <div className="modal" onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }} onKeyDown={e => { if (e.key === 'Escape' && !busy) onClose(); }}>
      <form className="sheet dayclose" role="dialog" aria-modal="true" aria-label={`${label} 접수 중지`} onSubmit={submit} noValidate>
        <div className="dc-head"><b>{label} 접수 중지</b>
          <small>체크한 단지는 {slot ? '이 시간대에' : '이 날'} 신청 페이지에서 접수할 수 없습니다. 체크를 모두 풀고 저장하면 다시 받습니다.{total > 0 && ` 이미 잡힌 신청 ${total}건은 그대로 남습니다.`}</small></div>
        {onAdd && <button type="button" className="btn sm dc-add" onClick={onAdd}>＋ 이 시간대로 신청 추가</button>}
        <div className="dc-list" role="group" aria-label="중지할 단지">
          <label className={'dc-opt all' + (all ? ' on' : '')}>
            <input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} autoFocus />
            <span>전체 단지</span><em>{all ? (slot ? '모든 단지 이 시간대 접수 중지' : '모든 단지 접수 중지') : '단지를 골라서 막으려면 아래에서 선택'}</em>
          </label>
          {names.map(n => {
            const on = all || sel.has(n); const cnt = pending(n);
            return (
              <label key={n} className={'dc-opt' + (on ? ' on' : '') + (all ? ' dim' : '')}>
                <input type="checkbox" checked={on} disabled={all} onChange={() => flip(n)} aria-label={n} />
                <span>{n}</span><em>{on ? '접수 중지' : '접수 받음'}{cnt > 0 && ` · 신청 ${cnt}건`}</em>
              </label>
            );
          })}
          {!names.length && <p className="note" style={{ margin: '6px 0 0' }}>접수 중인 등록 단지가 없습니다 — 설정 탭에서 단지를 먼저 등록하세요.</p>}
        </div>
        {target.length > 0 && <input className="dc-reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={40} placeholder="사유 (선택) 예: 장비 점검" aria-label="중지 사유" />}
        {err && <div className="err">{err}</div>}
        <div className="row" style={{ marginTop: 14 }}>
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>취소</button>
          <button type="submit" className={'btn' + (target.length ? ' danger' : '')} disabled={busy || !changed}>{busy ? '저장 중…' : !target.length ? (cur.length ? '다시 받기' : '저장') : '접수 중지'}</button>
        </div>
      </form>
    </div>
  );
}
