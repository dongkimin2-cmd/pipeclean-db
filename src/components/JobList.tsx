/** 신청 목록·진행 중 탭 공용 — 일정 순 목록 행(날짜 박스 · 주소 · 상태·연락처) + 누르면 세부 카드가 펼쳐짐 */
import { useState, type ReactNode } from 'react';
import { dow, today } from '../lib/format';
import { teamLabel, type Request } from '../lib/types';

/** "2026-09-17 11:00~13:00" → { d: '9/17', w: '목', t: '11~13시' } (목록 칸이 좁아 시간대는 짧게) */
export function splitWish(wish: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:\s+(.+))?$/.exec(wish.trim());
  if (!m) return { d: wish || '일정 미정', w: '', t: '' };
  const t = (m[4] ?? '').replace(/^(\d{1,2}):00~(\d{1,2}):00$/, '$1~$2시');
  return { d: `${Number(m[2])}/${Number(m[3])}`, w: dow(`${m[1]}-${m[2]}-${m[3]}`), t };
}

export const pillOf = (s: Request['status']) => s === '신규' ? 'new' : s === '접수완료' ? 'acc' : s === '출동중' ? 'go' : 'done';

/** 목록 행 하나. open 이면 children(세부 카드·편집기)을 아래에 펼침 */
export function JobRow({ r, open, onToggle, children }: { r: Request; open: boolean; onToggle: () => void; children?: ReactNode }) {
  const w = splitWish(r.wish);
  const isToday = r.wish.slice(0, 10) === today();   // 오늘 시공(방문) 건은 강조
  return (
    <div className={'wjob st-' + r.status + (open ? ' open' : '') + (isToday ? ' today' : '')} data-id={r.id}>
      <button type="button" className={'wrow ' + pillOf(r.status)} onClick={onToggle} aria-expanded={open}>
        <span className="wdate">{isToday ? <b className="tdy">오늘</b> : <b>{w.d}</b>}<small>{w.w ? `(${w.w}) ` : ''}{w.t || (w.w ? '시간 미정' : '')}</small></span>
        <span className="waddr">{r.addr}<small><span className={'pill ' + pillOf(r.status)}>{r.status}{r.status !== '신규' && r.assignee_name ? ` · ${teamLabel(r)}` : ''}</span>{r.phone}</small></span>
        <span className="wchev" aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && children}
    </div>
  );
}

/** 항목(extras)에서 "메모: …" 조각을 떼어 냄 → { memo, rest } (조각 구분자 ' · '). 메모만 바꿔 다시 합칠 때 씀 */
export function splitMemo(extras: string) {
  const parts = extras.split(' · ').map(x => x.trim()).filter(Boolean);
  const memo = parts.filter(x => x.startsWith('메모:')).map(x => x.replace(/^메모:\s*/, '')).join(' / ');
  return { memo, rest: parts.filter(x => !x.startsWith('메모:')) };
}
/** 메모 → 항목 문자열(다른 항목·홍보 꼬리표는 보존, 메모는 맨 뒤 "메모: …") */
export function withMemo(extras: string, memo: string) {
  const mm = memo.replace(/\s+/g, ' ').trim().slice(0, 300);
  return [...splitMemo(extras).rest, ...(mm ? ['메모: ' + mm] : [])].join(' · ');
}

/** 메모만 수정하는 작은 편집기(신청 목록 세부 카드) */
export function MemoEditor({ r, busy, onSave, onCancel }: { r: Request; busy: boolean; onSave: (extras: string) => void; onCancel: () => void }) {
  const [memo, setMemo] = useState(splitMemo(r.extras).memo);
  const extras = withMemo(r.extras, memo);
  return (
    <div className="sizes-editor schedit">
      <label>메모 <span style={{ fontWeight: 400 }}>(고객 요청·통화 내용·현장 특이사항, 300자)</span></label>
      <textarea value={memo} onChange={e => setMemo(e.target.value)} rows={3} maxLength={300} placeholder="예: 방문 전 전화, 주차는 지하 2층" aria-label="메모" />
      <div className="row" style={{ marginTop: 10 }}>
        <button type="button" className="btn sm ghost" onClick={onCancel} disabled={busy}>취소</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn sm" onClick={() => onSave(extras)} disabled={busy || extras === r.extras}>{busy ? '저장 중…' : '메모 저장'}</button>
      </div>
    </div>
  );
}
