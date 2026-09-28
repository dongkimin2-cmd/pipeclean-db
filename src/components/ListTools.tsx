import { useEffect, useMemo, useState } from 'react';
import type { Request } from '../lib/types';

/**
 * 신청 목록 공용 도구 — 검색 · 단지 필터 · 정렬 · 페이지 나누기.
 * 관리자 신청 목록, 기사 신청 목록, 기사 진행 중 탭이 같이 씀.
 */
export type SortKey = 'sub_desc' | 'sub_asc' | 'wish_asc' | 'wish_desc';
export const SORTS: { k: SortKey; label: string }[] = [
  { k: 'sub_desc', label: '신청일 최신순' }, { k: 'sub_asc', label: '신청일 오래된순' },
  { k: 'wish_asc', label: '일정 빠른순' }, { k: 'wish_desc', label: '일정 늦은순' },
];
export const PAGE_SIZE = 20;

export const aptOf = (addr: string) => { const m = /^(.*?)\s*\d+\s*동/.exec(addr); return m ? m[1].trim() : ''; };
const cmp = (a: string, b: string) => a.localeCompare(b);
/** 희망 일시 정렬 키 — "2026-10-06 9:00~11:00" → "2026-10-06 09:00" (24차: 시각을 두 자리로 맞춰 9시가 12시보다 앞에 오게. 문자열 비교로는 "9" > "1" 이라 9시가 맨 뒤로 갔음).
 *  시간 미정("2026-10-06")은 그 날 맨 뒤(" 99:99"), 날짜 형식이 아니면 원문 그대로 */
export const wishKey = (wish: string) => {
  const m = /^(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}):(\d{2}))?/.exec(wish.trim());
  if (!m) return wish;
  return m[1] + ' ' + (m[2] ? m[2].padStart(2, '0') + ':' + m[3] : '99:99');
};
export function sortBy(list: Request[], k: SortKey): Request[] {
  const L = [...list];
  switch (k) {
    case 'sub_asc': return L.sort((a, b) => cmp(a.submitted_at, b.submitted_at));
    case 'wish_asc': return L.sort((a, b) => (!a.wish === !b.wish ? cmp(wishKey(a.wish), wishKey(b.wish)) || cmp(a.submitted_at, b.submitted_at) : a.wish ? -1 : 1));
    case 'wish_desc': return L.sort((a, b) => (!a.wish === !b.wish ? cmp(wishKey(b.wish), wishKey(a.wish)) || cmp(a.submitted_at, b.submitted_at) : a.wish ? -1 : 1));
    default: return L.sort((a, b) => cmp(b.submitted_at, a.submitted_at));
  }
}

/** 검색어 일치 — 주소·연락처(숫자만도)·항목·희망일, withAssignee 면 담당 기사도 */
export function matches(r: Request, q: string, withAssignee: boolean) {
  const qq = q.trim().toLowerCase(); if (!qq) return true;
  const qd = qq.replace(/\D/g, '');
  const hay = [r.addr, r.phone, r.extras, r.wish, withAssignee ? (r.assignee_name ?? '') : ''].join(' ').toLowerCase();
  return hay.includes(qq) || (qd.length >= 3 && r.phone.replace(/\D/g, '').includes(qd));
}

export interface ListState { q: string; apt: string; sort: SortKey; page: number }

/** 목록 상태 + 걸러지고 정렬된 결과 + 현재 페이지 조각 */
export function useListTools(source: Request[], opts: { withAssignee: boolean; keepNewFirst?: boolean; defaultSort?: SortKey }) {
  const [q, setQ] = useState('');
  const [apt, setApt] = useState('');
  const [sort, setSort] = useState<SortKey>(opts.defaultSort ?? 'sub_desc');
  const [page, setPage] = useState(1);
  const apts = useMemo(() => Array.from(new Set(source.map(r => aptOf(r.addr)).filter(Boolean))).sort(), [source]);
  const all = useMemo(() => {
    let L = source;
    if (apt) L = L.filter(r => aptOf(r.addr) === apt);
    if (q.trim()) L = L.filter(r => matches(r, q, opts.withAssignee));
    L = sortBy(L, sort);
    if (opts.keepNewFirst && sort === 'sub_desc') L.sort((a, b) => (a.status === '신규' ? 0 : 1) - (b.status === '신규' ? 0 : 1));   // 안정 정렬
    return L;
  }, [source, apt, q, sort, opts.withAssignee, opts.keepNewFirst]);
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const cur = Math.min(page, pages);
  useEffect(() => { setPage(1); }, [q, apt, sort]);   // 조건이 바뀌면 첫 페이지로
  const items = all.slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE);
  const filtered = !!(q.trim() || apt);
  return { q, setQ, apt, setApt, sort, setSort, apts, all, items, page: cur, pages, setPage, filtered };
}

/** 검색 · 단지 · 정렬 도구줄 */
export function ListToolbar({ t, placeholder, noSort }: { t: ReturnType<typeof useListTools>; placeholder: string; noSort?: boolean }) {
  return (
    <div className={'toolbar' + (noSort ? ' nosort' : '')}>
      <input className="search" type="search" value={t.q} onChange={e => t.setQ(e.target.value)} placeholder={placeholder} aria-label="검색" />
      <select value={t.apt} onChange={e => t.setApt(e.target.value)} aria-label="단지"><option value="">전체 단지</option>{t.apts.map(a => <option key={a} value={a}>{a}</option>)}</select>
      {!noSort && <select value={t.sort} onChange={e => t.setSort(e.target.value as SortKey)} aria-label="정렬">{SORTS.map(o => <option key={o.k} value={o.k}>{o.label}</option>)}</select>}
    </div>
  );
}

/** 아무 배열이나 20건씩 페이지로 — 기사 관리·단지 목록 등 신청 외 목록용 */
export function usePaging<T>(all: T[], resetKey: string) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const cur = Math.min(page, pages);
  useEffect(() => { setPage(1); }, [resetKey]);
  return { all, items: all.slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE), page: cur, pages, setPage };
}

/** 페이지 이동 — 넘어갈 페이지가 없어도 1페이지로 항상 표시(‹ › 는 비활성) */
export function Pager({ t }: { t: { all: unknown[]; page: number; pages: number; setPage: (p: number) => void } }) {
  const go = (p: number) => { t.setPage(Math.min(t.pages, Math.max(1, p))); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  // 현재 페이지 주변 ±2 와 처음·끝
  const nums: (number | '…')[] = [];
  for (let p = 1; p <= t.pages; p++) {
    if (p === 1 || p === t.pages || Math.abs(p - t.page) <= 2) nums.push(p);
    else if (nums[nums.length - 1] !== '…') nums.push('…');
  }
  return (
    <div className="pager" role="navigation" aria-label="페이지">
      <button type="button" onClick={() => go(t.page - 1)} disabled={t.page === 1}>‹</button>
      {nums.map((n, i) => n === '…' ? <span key={'e' + i} className="ell">…</span>
        : <button key={n} type="button" className={n === t.page ? 'on' : ''} onClick={() => go(n)}>{n}</button>)}
      <button type="button" onClick={() => go(t.page + 1)} disabled={t.page === t.pages}>›</button>
      <span className="pinfo">{t.all.length === 0 ? '0건' : `${(t.page - 1) * PAGE_SIZE + 1}–${Math.min(t.page * PAGE_SIZE, t.all.length)} / ${t.all.length}건`}</span>
    </div>
  );
}
