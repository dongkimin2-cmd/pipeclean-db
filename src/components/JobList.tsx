/** 일정·메모 공용 도우미 — 날짜 박스 글자(splitWish), 상태 알약 색(pillOf), 항목의 "메모: …" 조각 다루기(splitMemo/withMemo).
 *  41차: 행 목록(JobRow)과 신청 목록 메모 편집기(MemoEditor)는 '내 일정' 이 날짜 격자로 바뀌면서 삭제 */
import { dow } from '../lib/format';
import type { Request } from '../lib/types';

/** "2026-09-17 11:00~13:00" → { d: '9/17', w: '목', t: '11~13시' } (목록 칸이 좁아 시간대는 짧게) */
export function splitWish(wish: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:\s+(.+))?$/.exec(wish.trim());
  if (!m) return { d: wish || '일정 미정', w: '', t: '' };
  const t = (m[4] ?? '').replace(/^(\d{1,2}):00~(\d{1,2}):00$/, '$1~$2시');
  return { d: `${Number(m[2])}/${Number(m[3])}`, w: dow(`${m[1]}-${m[2]}-${m[3]}`), t };
}

export const pillOf = (s: Request['status']) => s === '신규' ? 'new' : s === '접수완료' ? 'acc' : s === '출동중' ? 'go' : 'done';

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
