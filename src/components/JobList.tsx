/** 신청 목록·진행 중 탭 공용 — 일정 순 목록 행(날짜 박스 · 주소 · 상태·연락처) + 누르면 세부 카드가 펼쳐짐 */
import type { ReactNode } from 'react';
import { dow, today } from '../lib/format';
import type { Request } from '../lib/types';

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
        <span className="waddr">{r.addr}<small><span className={'pill ' + pillOf(r.status)}>{r.status}{r.status !== '신규' && r.assignee_name ? ` · ${r.assignee_name}` : ''}</span>{r.phone}</small></span>
        <span className="wchev" aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && children}
    </div>
  );
}
