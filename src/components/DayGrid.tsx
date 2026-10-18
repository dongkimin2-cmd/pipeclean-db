/** 신청 목록(관리자)·내 일정(41차, 기사·관리자) 공용 — 날짜 행(월/일·요일) + 시간대 격자(TIMES, 21차부터 3칸). 달 단위(평일만)로 넘기고, 시공이 있는 칸을 누르면 그 날 아래에 세부 카드가 펼쳐짐.
 *  오늘 이전의 미완료 건은 맨 위 "지난 일정" 묶음, 날짜 형식이 아닌 건은 맨 아래 "일정 미정" 묶음. 시간대가 격자 칸에 없는 건(시간 미정 등)은 그 날 행 아래 한 줄로 */
import { useEffect, useState, type ReactNode } from 'react';
import { dow, today } from '../lib/format';
import { teamLabel, type Request } from '../lib/types';
import { pillOf } from './JobList';
import { TIMES } from './RequestFields';
import { aptOf } from './ListTools';

/** 한 화면 = 한 달(주말·공휴일 제외한 평일). offset 0 = 이번 달(오늘부터 — 지난 날짜는 안 보임), 1 = 다음 달 … */
export const monthStart = (ymd: string, plus: number) => { const d = new Date(ymd.slice(0, 7) + '-01T00:00:00'); d.setMonth(d.getMonth() + plus); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`; };
export const monthEnd = (ymd: string) => { const d = new Date(ymd.slice(0, 7) + '-01T00:00:00'); d.setMonth(d.getMonth() + 1); d.setDate(0); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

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
  holidays?: Record<string, string>;    // { 'YYYY-MM-DD': 이름 } — 주말과 함께 행에서 항상 제외. 그 날짜의 신청은 아래 "주말·공휴일 접수" 묶음에 표시
  closed?: Record<string, string>;      // 접수 중지일 { 'YYYY-MM-DD': 사유 } (v15, 22차) — 행은 남기고 날짜 박스에 "중지" 표시(기존 신청은 그대로 보임)
  partClosed?: Record<string, string[]>;   // 40차(v20): 일부 단지만 접수 중지인 날 { 'YYYY-MM-DD': [단지명…] } — 날짜 박스에 "일부 중지" + 행 아래 한 줄(행 빗금은 없음)
  slotClosed?: Record<string, { all: boolean; apts: string[] }>;   // 43차(v22): 시간대 중지 { 'YYYY-MM-DD|12:00~14:00': { all: 전체 단지, apts: 단지별 } } — 빈 칸에 "중지"/"일부 중지", 행 아래 한 줄
  onDateClick?: (d: string) => void;    // 23차(관리자): 날짜 박스를 누르면 그 날 접수 중지 설정(40차: 단지 선택 창) (오늘 이후 행만). 42차: 내 일정에서는 그 날을 내 휴가로 등록·취소
  dateMark?: (d: string) => string | null;   // 42차: 날짜 박스에 붙일 표시(내 일정의 "휴가") — 있으면 행에 .myvac
  dateAria?: (d: string, md: string) => string;   // 42차: 날짜 버튼의 aria-label(안 주면 접수 중지 설정 문구)
  dateTitle?: string;                   // 42차: 날짜 버튼의 title(안 주면 접수 중지 안내)
  onEmptyClick?: (d: string, time: string) => void;   // 23차(관리자): 빈 시간대 칸을 누르면 그 날·시간대로 신청 추가 폼
  rowExtra?: (d: string) => ReactNode;   // 29차: 행 아래에 끼워 넣을 내용(빈 칸에서 연 추가 폼 — 누른 자리 근처에 뜨게)
  dayNote?: (d: string) => { text: string; block: boolean } | null;   // 32차: 그 날 휴가인 기사·기사 부족으로 접수가 막힌 단지 — 행 아래 한 줄(오늘 이후 행만)
  nav?: boolean;                        // 33차: false 면 달 넘기기를 격자 안에 그리지 않음(화면 맨 위에 MonthNav 를 따로 둘 때)
}

/** 달 넘기기 — ‹ 2026년 10월 [이번 달] › (33차: 신청 목록 화면 맨 위에 따로 둘 수 있게 분리). offset 0 = 이번 달 */
export function MonthNav({ offset, setOffset, className = '' }: { offset: number; setOffset: (n: number) => void; className?: string }) {
  const mStart = monthStart(today(), offset);
  const ym = `${Number(mStart.slice(0, 4))}년 ${Number(mStart.slice(5, 7))}월`;
  return (
    <div className={'dnav' + (className ? ' ' + className : '')} role="navigation" aria-label="기간">
      <button type="button" onClick={() => setOffset(offset - 1)} disabled={offset <= 0} aria-label="이전 달">‹</button>
      <span className="drange"><b>{ym}</b>{offset === 0 ? <span className="dtag">이번 달</span> : offset === 1 ? <span className="dtag">다음 달</span> : <button type="button" className="linkbtn" onClick={() => setOffset(0)}>이번 달로</button>}</span>
      <button type="button" onClick={() => setOffset(offset + 1)} aria-label="다음 달">›</button>
    </div>
  );
}

export function DayGrid({ items, open, onToggle, detail, offset, setOffset, holidays = {}, closed = {}, partClosed = {}, slotClosed = {}, onDateClick, dateMark, dateAria, dateTitle, onEmptyClick, rowExtra, dayNote, nav = true }: DayGridProps) {
  const t0 = today();
  const mStart = monthStart(t0, offset), end = monthEnd(mStart);   // 달의 1일 ~ 말일
  const start = offset === 0 ? t0 : mStart;                          // 이번 달은 오늘부터(지난 날짜 숨김)
  const days: string[] = [];
  const byDate = new Map<string, Request[]>();
  const undated: Request[] = [];
  let before = 0, after = 0;   // 이 화면 밖의 건수(넘기기 안내)
  for (const r of items) {
    const d = wishDate(r.wish);
    if (!d) { undated.push(r); continue; }
    (byDate.get(d) ?? byDate.set(d, []).get(d)!).push(r);
    if (d < start && offset > 0) before++;
    if (d > end) after++;
  }
  // 표시할 날: 주말·공휴일은 항상 제외(사용자 결정). 그 날짜에 신청이 있으면(관리자 수동 저장·옛 데이터) 격자 대신 아래 묶음에 표시
  const isOff = (d: string) => isWeekend(d) || !!holidays[d];
  for (let d = start; d <= end; d = addDays(d, 1)) { if (!isOff(d)) days.push(d); }   // 주말·공휴일 제외
  const offDays = Array.from(byDate.keys()).filter(d => isOff(d) && d >= start && d <= end).sort();
  const offList = offDays.flatMap(d => byDate.get(d)!);
  // 지난 일정(오늘 이전, 첫 화면에서만) — 날짜 오름차순
  const pastDays = offset === 0 ? Array.from(byDate.keys()).filter(d => d < t0).sort() : [];   // 오늘 이전의 미완료 건(격자에는 지난 날짜가 없으므로 묶음으로)
  const pastCount = pastDays.reduce((n, d) => n + byDate.get(d)!.length, 0);
  const openReq = (list: Request[]) => list.find(r => r.id === open);
  // 겹친 칸(같은 날·시간대 2건 이상)은 행에서는 먼저 접수된 건 하나만 + 겹침 배지 → 누르면 행 아래에 전부(접수 순) 펼침
  const [openGroup, setOpenGroup] = useState<string | null>(null);   // "YYYY-MM-DD|시간대"
  useEffect(() => { setOpenGroup(null); }, [offset]);
  // 겹침: 날짜+시간대+**단지**가 같은 건을 접수 시각순으로 — 첫 건 이후는 clashWith = 첫 건 (28차: 다른 단지끼리 같은 시간대는 겹침이 아님 — 칸에 나란히 쌓임)
  const clashMap = new Map<string, Request>();
  let clashCount = 0;
  for (const list of byDate.values()) {
    const groups = new Map<string, Request[]>();
    for (const r of list) { const t = wishTime(r.wish); if (!TIMES.includes(t)) continue; const k = t + '|' + aptOf(r.addr); (groups.get(k) ?? groups.set(k, []).get(k)!).push(r); }
    for (const g of groups.values()) { if (g.length < 2) continue; g.sort(bySubmitted); for (const r of g.slice(1)) { clashMap.set(r.id, g[0]); clashCount++; } }
  }
  const multiApt = new Set(items.map(r => aptOf(r.addr))).size > 1;   // 단지가 둘 이상이면 칸에 단지명도 한 줄
  const sameAptClash = (cell: Request[]) => cell.some(r => clashMap.has(r.id));   // 칸 안에 같은 단지 중복이 있는지
  const infoOf = (r: Request): SlotInfo => ({ clashWith: clashMap.get(r.id) ?? null });

  const row = (d: string, cls = '') => {
    const list = byDate.get(d) ?? [];
    const isToday = d === t0;
    const free = !list.length;
    const cells = TIMES.map(T => list.filter(r => wishTime(r.wish) === T).sort(bySubmitted));   // 먼저 접수된 건이 위
    const rest = list.filter(r => !TIMES.includes(wishTime(r.wish)));   // 시간 미정 · 격자에 없는 시간대(옛 11~13시 등)
    const o = openReq(list);
    const act = d >= t0 && !cls.includes('past');   // 지난 날짜 행은 관리자 동작 없음
    const vn = act && dayNote ? dayNote(d) : null;
    const part = !(d in closed) && partClosed[d]?.length ? partClosed[d] : null;   // 일부 단지만 중지
    const sc = (T: string) => slotClosed[d + '|' + T];   // 43차: 그 시간대 중지(전체/단지별)
    const slotLines = !(d in closed) ? TIMES.filter(T => sc(T)).map(T => `${shortTime(T)} ${sc(T)!.all ? '전체' : sc(T)!.apts.map(n => n.replace(/아파트$/, '')).join(', ')}`) : [];
    const mark = dateMark ? dateMark(d) : null;
    const dateInner = <><b>{md(d)}</b><small>({dow(d)})</small>{isToday && <em>오늘</em>}{d in closed ? <em className="lock">중지</em> : part && <em className="lock part">일부 중지</em>}{mark && <em className="vac">{mark}</em>}</>;
    return (
      <div key={d} className={'dday' + (isToday ? ' today' : '') + (free ? ' free' : '') + cls + (o ? ' open' : '') + (d in closed ? ' closed' : part ? ' partclosed' : '') + (mark ? ' myvac' : '')} data-date={d}
        title={d in closed ? '접수 중지' + (closed[d] ? ' — ' + closed[d] : '') : part ? '접수 중지(일부 단지) — ' + part.join(', ') : undefined}>
        <div className="drow">
          {onDateClick && act
            ? <button type="button" className="ddate act" onClick={() => onDateClick(d)} aria-label={dateAria ? dateAria(d, `${md(d)}(${dow(d)})`) : `${md(d)}(${dow(d)}) 접수 중지 설정 — 현재 ${d in closed ? '접수 중지' : part ? '일부 단지 중지' : '접수 중'}`} title={dateTitle ?? '누르면 이 날 접수를 중지할 단지 선택'}>{dateInner}</button>
            : <div className="ddate">{dateInner}</div>}
          <div className="dslots">
            {TIMES.map((T, i) => cells[i].length > 1 && sameAptClash(cells[i]) ? (
              <div key={T} className="dcell clash">
                <SlotBtn r={cells[i][0]} label={shortTime(T)} apt={multiApt} on={openGroup === d + '|' + T} group={cells[i].length} onClick={() => setOpenGroup(openGroup === d + '|' + T ? null : d + '|' + T)} />
              </div>
            ) : cells[i].length ? (
              <div key={T} className="dcell">{cells[i].map(r => <SlotBtn key={r.id} r={r} label={shortTime(T)} apt={multiApt} on={open === r.id} onClick={() => onToggle(r.id)} />)}</div>
            ) : (
              onEmptyClick && act
                ? <button key={T} type="button" className={'dslot empty addable' + (sc(T) ? (sc(T)!.all ? ' slotclosed' : ' slotpart') : '')} onClick={() => onEmptyClick(d, T)}
                    aria-label={`${md(d)} ${shortTime(T)} ${sc(T) ? (sc(T)!.all ? '접수 중지 — ' : '일부 단지 중지 — ') : ''}신청 추가·접수 중지`} title={sc(T) ? '접수 중지 시간대 — 누르면 설정 변경' : '누르면 이 시간대로 신청 추가 또는 접수 중지'}>
                    <span className="t">{shortTime(T)}</span><span className="u plus">{sc(T) ? (sc(T)!.all ? '중지' : '일부 중지') : '＋'}</span></button>
                : <div key={T} className={'dslot empty' + (sc(T) ? (sc(T)!.all ? ' slotclosed' : ' slotpart') : '')}><span className="t">{shortTime(T)}</span>{sc(T) ? <span className="u plus">{sc(T)!.all ? '중지' : '일부 중지'}</span> : !free && <span className="u">—</span>}</div>
            ))}
          </div>
        </div>
        {part && <div className="dvac block dpart">접수 중지 {part.map(n => n.replace(/아파트$/, '')).join(', ')}</div>}
        {slotLines.length > 0 && <div className="dvac block dpart dslotline">시간대 접수 중지 · {slotLines.join(' · ')}</div>}
        {vn && <div className={'dvac' + (vn.block ? ' block' : '')}>{vn.text}</div>}
        {rest.map(r => <NoSlotBtn key={r.id} r={r} on={open === r.id} onClick={() => onToggle(r.id)} />)}
        {TIMES.map((T, i) => openGroup === d + '|' + T && cells[i].length > 1 && sameAptClash(cells[i]) && (
          <div key={'g' + T} className="dclash" data-time={T}>
            <div className="dclash-list">
              {cells[i].map(r => <SlotBtn key={r.id} r={r} label={shortTime(T)} apt={multiApt} on={open === r.id} clash={clashMap.has(r.id)} onClick={() => onToggle(r.id)} />)}
            </div>
          </div>
        ))}
        {o && <div className="ddetail">{detail(o, infoOf(o))}</div>}
        {rowExtra?.(d)}
      </div>
    );
  };

  return (
    <div className="dgrid">
      {nav && <MonthNav offset={offset} setOffset={setOffset} />}
      {(before > 0 || after > 0) && <p className="dhint">{before > 0 && `이전 기간 ${before}건`}{before > 0 && after > 0 && ' · '}{after > 0 && `이후 기간 ${after}건`} — ‹ › 로 넘겨 보세요</p>}
      {clashCount > 0 && <p className="dhint clash">⚠ 시간 중복 {clashCount}건 — 빨간 "중복" 칸을 누르면 같은 시간대의 신청이 모두 펼쳐집니다</p>}
      {pastDays.length > 0 && <>
        <div className="dgroup past">지난 일정 <b>{pastCount}</b>건 — 아직 완료되지 않은 건</div>
        {pastDays.map(d => row(d, ' past'))}
      </>}
      {days.map(d => row(d))}
      {offList.length > 0 && <>
        <div className="dgroup">주말·공휴일 접수 <b>{offList.length}</b>건 — 접수 불가일에 잡힌 일정, 조정 필요</div>
        <div className="dday undated">
          {offList.map(r => <NoSlotBtn key={r.id} r={r} on={open === r.id} withDate={holidays[wishDate(r.wish) ?? ''] || '주말'} onClick={() => onToggle(r.id)} />)}
          {openReq(offList) && <div className="ddetail">{detail(openReq(offList)!, infoOf(openReq(offList)!))}</div>}
        </div>
      </>}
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

/** 칸 버튼. group=N 이면 겹친 칸의 대표(먼저 접수된 건) — 빨강 배지 "중복", 누르면 펼침 / clash 면 펼침 목록 안의 나중 접수 건(빨강 점선 + "중복") */
function SlotBtn({ r, label, on, clash = false, group = 0, apt = false, onClick }: { r: Request; label: string; on: boolean; clash?: boolean; group?: number; apt?: boolean; onClick: () => void }) {
  const u = unitOf(r.addr);
  const an = apt ? aptOf(r.addr).replace(/아파트$/, '') : '';   // 단지가 여럿일 때만 짧은 단지명
  return (
    <button type="button" className={'dslot has ' + pillOf(r.status) + ' st-' + r.status + (on ? ' on' : '') + (clash ? ' clash' : '') + (group ? ' group' : '')} data-id={r.id} onClick={onClick} aria-expanded={on}
      aria-label={`${label} ${r.addr} ${r.status}${group ? ` 중복 ${group}건` : clash ? ' 중복' : ''}`}>
      {group > 0 && <span className="cl">{group > 2 ? `중복 ${group}건` : '중복'}</span>}
      {clash && <span className="cl">중복</span>}
      <span className="t">{label}</span>
      {an && <span className="a">{an}</span>}
      <span className="u">{u.a}{u.b && <><br />{u.b}</>}</span>
      <span className={'s pill ' + pillOf(r.status)}>{r.status}</span>
    </button>
  );
}

/** 시간대 격자 칸에 없는 건(시간 미정 등) — 행 아래 한 줄 */
function NoSlotBtn({ r, on, withDate, onClick }: { r: Request; on: boolean; withDate?: string; onClick: () => void }) {
  const t = wishTime(r.wish);
  const d = wishDate(r.wish);
  return (
    <button type="button" className={'dnoslot st-' + r.status + (on ? ' on' : '') + (withDate ? ' dated' : '')} data-id={r.id} onClick={onClick} aria-expanded={on}>
      <span className="t">{withDate && d ? `${md(d)}(${dow(d)}) ${shortTime(t) || ''} · ${withDate}` : (t || '시간 미정')}</span>
      <b>{r.addr}</b>
      <span className={'pill ' + pillOf(r.status)}>{r.status}{r.status !== '신규' && r.assignee_name ? ` · ${teamLabel(r)}` : ''}</span>
      <span className="wchev" aria-hidden="true">{on ? '▴' : '▾'}</span>
    </button>
  );
}
