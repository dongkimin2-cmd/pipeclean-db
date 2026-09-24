/** 신청 목록 — 날짜 행(월/일·요일) + 시간대 4칸 격자. 2주 단위(평일만)로 넘기고, 시공이 있는 칸을 누르면 그 날 아래에 세부 카드가 펼쳐짐.
 *  오늘 이전의 미완료 건은 맨 위 "지난 일정" 묶음, 날짜 형식이 아닌 건은 맨 아래 "일정 미정" 묶음. 시간대가 4칸에 없는 건(시간 미정 등)은 그 날 행 아래 한 줄로 */
import type { ReactNode } from 'react';
import { dow, today } from '../lib/format';
import type { Request } from '../lib/types';
import { pillOf } from './JobList';
import { TIMES } from './RequestFields';

export const DAYS_PER_PAGE = 14;   // 한 화면 = 오늘부터 14일(평일 10일)

const pad = (n: number) => String(n).padStart(2, '0');
export const addDays = (ymd: string, n: number) => { const d = new Date(ymd + 'T00:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const isWeekend = (ymd: string) => { const w = new Date(ymd + 'T00:00:00').getDay(); return w === 0 || w === 6; };
const md = (ymd: string) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`;
const shortTime = (t: string) => t.replace(/^(\d{1,2}):00~(\d{1,2}):00$/, '$1~$2시');
/** wish 의 날짜 부분(YYYY-MM-DD) — 형식이 아니면 null */
export const wishDate = (wish: string) => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(wish.trim()); return m ? m[1] : null; };
const wishTime = (wish: string) => wish.trim().slice(11).trim();
/** 주소에서 "103동 804호" 만 (칸이 좁아 단지명은 뺌) */
export const unitOf = (addr: string) => { const m = /(\d+동)\s*(\d+호)?/.exec(addr); return m ? { a: m[1], b: m[2] ?? '' } : { a: addr, b: '' }; };

/** 같은 날·같은 시간대에 2건 이상이면(구글 폼은 정원 검사를 안 하므로 가능) 접수 시각이 늦은 건에 '겹침' 표시 → 관리자가 일정 조정 */
export interface SlotInfo { clashWith: Request | null }
const bySubmitted = (a: Request, b: Request) => a.submitted_at.localeCompare(b.submitted_at);

export interface DayGridProps {
  items: Request[];
  open: string | null;
  onToggle: (id: string) => void;
  detail: (r: Request, info: SlotInfo) => ReactNode;   // 열린 건의 세부 카드 (info.clashWith = 같은 시간대에 먼저 접수된 건)
  offset: number;                       // 0 = 오늘부터 2주, 1 = 그 다음 2주 …
  setOffset: (n: number) => void;
}

export function DayGrid({ items, open, onToggle, detail, offset, setOffset }: DayGridProps) {
  const t0 = today();
  const start = addDays(t0, offset * DAYS_PER_PAGE), end = addDays(start, DAYS_PER_PAGE - 1);
  const days: string[] = [];
  for (let i = 0; i < DAYS_PER_PAGE; i++) { const d = addDays(start, i); if (!isWeekend(d)) days.push(d); }
  const byDate = new Map<string, Request[]>();
  const undated: Request[] = [];
  let before = 0, after = 0;   // 이 화면 밖의 건수(넘기기 안내)
  for (const r of items) {
    const d = wishDate(r.wish);
    if (!d) { undated.push(r); continue; }
    (byDate.get(d) ?? byDate.set(d, []).get(d)!).push(r);
    if (d < start && !(offset === 0 && d < t0)) before++;
    if (d > end) after++;
  }
  // 지난 일정(오늘 이전, 첫 화면에서만) — 날짜 오름차순
  const pastDays = offset === 0 ? Array.from(byDate.keys()).filter(d => d < t0).sort() : [];
  const pastCount = pastDays.reduce((n, d) => n + byDate.get(d)!.length, 0);
  const openReq = (list: Request[]) => list.find(r => r.id === open);
  // 겹침: 날짜+시간대가 같은 건을 접수 시각순으로 — 첫 건 이후는 clashWith = 첫 건
  const clashMap = new Map<string, Request>();
  let clashCount = 0;
  for (const list of byDate.values()) {
    const groups = new Map<string, Request[]>();
    for (const r of list) { const t = wishTime(r.wish); if (!TIMES.includes(t)) continue; (groups.get(t) ?? groups.set(t, []).get(t)!).push(r); }
    for (const g of groups.values()) { if (g.length < 2) continue; g.sort(bySubmitted); for (const r of g.slice(1)) { clashMap.set(r.id, g[0]); clashCount++; } }
  }
  const infoOf = (r: Request): SlotInfo => ({ clashWith: clashMap.get(r.id) ?? null });

  const row = (d: string, cls = '') => {
    const list = byDate.get(d) ?? [];
    const isToday = d === t0;
    const free = !list.length;
    const cells = TIMES.map(T => list.filter(r => wishTime(r.wish) === T).sort(bySubmitted));   // 먼저 접수된 건이 위
    const rest = list.filter(r => !TIMES.includes(wishTime(r.wish)));   // 시간 미정 · 4칸에 없는 시간대
    const o = openReq(list);
    return (
      <div key={d} className={'dday' + (isToday ? ' today' : '') + (free ? ' free' : '') + cls + (o ? ' open' : '')} data-date={d}>
        <div className="drow">
          <div className="ddate"><b>{md(d)}</b><small>({dow(d)})</small>{isToday && <em>오늘</em>}</div>
          <div className="dslots">
            {TIMES.map((T, i) => cells[i].length ? (
              <div key={T} className={'dcell' + (cells[i].length > 1 ? ' clash' : '')}>{cells[i].map(r => <SlotBtn key={r.id} r={r} label={shortTime(T)} on={open === r.id} clash={clashMap.has(r.id)} onClick={() => onToggle(r.id)} />)}</div>
            ) : (
              <div key={T} className="dslot empty"><span className="t">{shortTime(T)}</span>{!free && <span className="u">—</span>}</div>
            ))}
          </div>
        </div>
        {rest.map(r => <NoSlotBtn key={r.id} r={r} on={open === r.id} onClick={() => onToggle(r.id)} />)}
        {o && <div className="ddetail">{detail(o, infoOf(o))}</div>}
      </div>
    );
  };

  return (
    <div className="dgrid">
      <div className="dnav" role="navigation" aria-label="기간">
        <button type="button" onClick={() => setOffset(offset - 1)} disabled={offset <= 0} aria-label="이전 2주">‹</button>
        <span className="drange"><b>{md(start)}({dow(start)}) ~ {md(end)}({dow(end)})</b>{offset !== 0 && <button type="button" className="linkbtn" onClick={() => setOffset(0)}>오늘로</button>}</span>
        <button type="button" onClick={() => setOffset(offset + 1)} aria-label="다음 2주">›</button>
      </div>
      {(before > 0 || after > 0) && <p className="dhint">{before > 0 && `이전 기간 ${before}건`}{before > 0 && after > 0 && ' · '}{after > 0 && `이후 기간 ${after}건`} — ‹ › 로 넘겨 보세요</p>}
      {clashCount > 0 && <p className="dhint clash">⚠ 시간 겹침 {clashCount}건 — 빨간 점선 칸(나중에 접수된 건)을 눌러 일정을 조정하세요</p>}
      {pastDays.length > 0 && <>
        <div className="dgroup past">지난 일정 <b>{pastCount}</b>건 — 아직 완료되지 않은 건</div>
        {pastDays.map(d => row(d, ' past'))}
      </>}
      {days.map(d => row(d))}
      {undated.length > 0 && <>
        <div className="dgroup">일정 미정 <b>{undated.length}</b>건</div>
        <div className="dday undated">
          {undated.map(r => <NoSlotBtn key={r.id} r={r} on={open === r.id} onClick={() => onToggle(r.id)} />)}
          {openReq(undated) && <div className="ddetail">{detail(openReq(undated)!, { clashWith: null })}</div>}
        </div>
      </>}
    </div>
  );
}

function SlotBtn({ r, label, on, clash, onClick }: { r: Request; label: string; on: boolean; clash: boolean; onClick: () => void }) {
  const u = unitOf(r.addr);
  return (
    <button type="button" className={'dslot has ' + pillOf(r.status) + ' st-' + r.status + (on ? ' on' : '') + (clash ? ' clash' : '')} data-id={r.id} onClick={onClick} aria-expanded={on} aria-label={`${label} ${r.addr} ${r.status}${clash ? ' 겹침' : ''}`}>
      {clash && <span className="cl">겹침</span>}
      <span className="t">{label}</span>
      <span className="u">{u.a}{u.b && <><br />{u.b}</>}</span>
      <span className={'s pill ' + pillOf(r.status)}>{r.status}</span>
    </button>
  );
}

/** 시간대 4칸에 없는 건(시간 미정 등) — 행 아래 한 줄 */
function NoSlotBtn({ r, on, onClick }: { r: Request; on: boolean; onClick: () => void }) {
  const t = wishTime(r.wish);
  return (
    <button type="button" className={'dnoslot st-' + r.status + (on ? ' on' : '')} data-id={r.id} onClick={onClick} aria-expanded={on}>
      <span className="t">{t || '시간 미정'}</span>
      <b>{r.addr}</b>
      <span className={'pill ' + pillOf(r.status)}>{r.status}{r.status !== '신규' && r.assignee_name ? ` · ${r.assignee_name}` : ''}</span>
      <span className="wchev" aria-hidden="true">{on ? '▴' : '▾'}</span>
    </button>
  );
}
