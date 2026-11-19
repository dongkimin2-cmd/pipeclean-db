/** 신청 목록(관리자)·내 일정(41차, 기사·관리자) 공용 — 날짜 행(월/일·요일) + 시간대 격자(TIMES, 21차부터 3칸). 달 단위(평일만)로 넘기고, 시공이 있는 칸을 누르면 그 날 아래에 세부 카드가 펼쳐짐.
 *  오늘 이전의 미완료 건은 맨 위 "지난 일정" 묶음, 날짜 형식이 아닌 건은 맨 아래 "일정 미정" 묶음. 시간대가 격자 칸에 없는 건(시간 미정 등)은 그 날 행 아래 한 줄로
 *  48차(v26): "중복"(같은 단지·같은 시간대 2건을 대표 칸 + 펼침 목록으로 보이던 것) 삭제 — 시간대 정원이 팀 수가 되어 같은 단지 2건이 정상.
 *  한 칸에 여러 건을 **팀 순(1팀 위, 2팀 아래, 팀 없으면 맨 아래·접수 순)** 으로 쌓고 칸 위에 팀 표시(.tm)
 *  48차: "지난 일정" 묶음은 접힌 채 시작(한 줄 버튼) — 누르면 펼침. 완료 안 된 지난 건이 쌓여도 이번 달 격자가 바로 보임 */
import { useState, type MouseEvent, type ReactNode } from 'react';
import { anchorPos, useKeepPos } from '../lib/keepPos';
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

const bySubmitted = (a: Request, b: Request) => a.submitted_at.localeCompare(b.submitted_at);
/** 칸에 붙일 팀 표시 — { name: '1팀', sort: 순서 }. 없으면 null(팀 없음·미배정) */
export interface TeamTag { name: string; sort: number }

export interface DayGridProps {
  items: Request[];
  open: string | null;
  onToggle: (id: string) => void;
  detail: (r: Request) => ReactNode;    // 열린 건의 세부 카드
  teamOf?: (r: Request) => TeamTag | null;   // 48차: 칸 위 팀 표시 + 칸 안 정렬(팀 sort 순, 팀 없으면 맨 아래)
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
  onEmptyClick?: (d: string, time: string) => void;   // 23차(관리자): 빈 시간대 칸을 누르면 그 날·시간대로 신청 추가 폼 · 52차: 내 일정(기사)도 신청 추가
  emptyLabel?: string;   // 52차: 빈 칸 aria/title 의 동작 이름(기본 "신청 추가·접수 중지" — 내 일정은 "신청 추가")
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

export function DayGrid({ items, open, onToggle, detail, teamOf, offset, setOffset, holidays = {}, closed = {}, partClosed = {}, slotClosed = {}, onDateClick, dateMark, dateAria, dateTitle, emptyLabel, onEmptyClick, rowExtra, dayNote, nav = true }: DayGridProps) {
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
  const [showPast, setShowPast] = useState(false);   // 48차: 지난 일정 접힘/펼침
  useKeepPos();   // 48차: 격자 안 버튼(칸·지난 일정·세부 카드의 버튼)을 누른 뒤 그 버튼이 화면 같은 자리에 남게
  const anchorClick = (e: MouseEvent<HTMLElement>) => { const b = (e.target as Element).closest?.('button'); if (b && (b as HTMLButtonElement).type !== 'submit') anchorPos(b); };
  const pastOpen = showPast || pastDays.some(d => byDate.get(d)!.some(r => r.id === open));   // 열린 세부 카드가 지난 건이면 펼친 채
  const openReq = (list: Request[]) => list.find(r => r.id === open);
  // 48차: 칸 안 정렬 — 팀 sort 순(1팀 → 2팀), 팀 없는 건은 맨 아래, 같은 팀이면 접수 순
  const tagOf = (r: Request) => teamOf?.(r) ?? null;
  const byTeam = (a: Request, b: Request) => { const ta = tagOf(a), tb = tagOf(b); return (ta ? ta.sort : 1e9) - (tb ? tb.sort : 1e9) || (ta?.name ?? '').localeCompare(tb?.name ?? '') || bySubmitted(a, b); };
  const multiApt = new Set(items.map(r => aptOf(r.addr))).size > 1;   // 단지가 둘 이상이면 칸에 단지명도 한 줄

  const row = (d: string, cls = '') => {
    const list = byDate.get(d) ?? [];
    const isToday = d === t0;
    const free = !list.length;
    const cells = TIMES.map(T => list.filter(r => wishTime(r.wish) === T).sort(byTeam));   // 48차: 1팀 위, 2팀 아래, 팀 없음 맨 아래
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
            {TIMES.map((T, i) => cells[i].length ? (
              <div key={T} className="dcell">{cells[i].map(r => <SlotBtn key={r.id} r={r} label={shortTime(T)} apt={multiApt} on={open === r.id} team={tagOf(r)?.name ?? null} onClick={() => onToggle(r.id)} />)}</div>
            ) : (
              onEmptyClick && act
                ? <button key={T} type="button" className={'dslot empty addable' + (sc(T) ? (sc(T)!.all ? ' slotclosed' : ' slotpart') : '')} onClick={() => onEmptyClick(d, T)}
                    aria-label={`${md(d)} ${shortTime(T)} ${sc(T) ? (sc(T)!.all ? '접수 중지 — ' : '일부 단지 중지 — ') : ''}${emptyLabel ?? '신청 추가·접수 중지'}`} title={emptyLabel ? `누르면 이 시간대로 ${emptyLabel}` : sc(T) ? '접수 중지 시간대 — 누르면 설정 변경' : '누르면 이 시간대로 신청 추가 또는 접수 중지'}>
                    <span className="t">{shortTime(T)}</span><span className="u plus">{sc(T) ? (sc(T)!.all ? '중지' : '일부 중지') : '＋'}</span></button>
                : <div key={T} className={'dslot empty' + (sc(T) ? (sc(T)!.all ? ' slotclosed' : ' slotpart') : '')}><span className="t">{shortTime(T)}</span>{sc(T) ? <span className="u plus">{sc(T)!.all ? '중지' : '일부 중지'}</span> : !free && <span className="u">—</span>}</div>
            ))}
          </div>
        </div>
        {part && <div className="dvac block dpart">접수 중지 {part.map(n => n.replace(/아파트$/, '')).join(', ')}</div>}
        {slotLines.length > 0 && <div className="dvac block dpart dslotline">시간대 접수 중지 · {slotLines.join(' · ')}</div>}
        {vn && <div className={'dvac' + (vn.block ? ' block' : '')}>{vn.text}</div>}
        {rest.map(r => <NoSlotBtn key={r.id} r={r} on={open === r.id} onClick={() => onToggle(r.id)} />)}
        {o && <div className="ddetail">{detail(o)}</div>}
        {rowExtra?.(d)}
      </div>
    );
  };

  return (
    <div className="dgrid" onClickCapture={anchorClick}>
      {nav && <MonthNav offset={offset} setOffset={setOffset} />}
      {(before > 0 || after > 0) && <p className="dhint">{before > 0 && `이전 기간 ${before}건`}{before > 0 && after > 0 && ' · '}{after > 0 && `이후 기간 ${after}건`} — ‹ › 로 넘겨 보세요</p>}
      {pastDays.length > 0 && <>
        <button type="button" className={'dgroup past' + (pastOpen ? ' open' : '')} onClick={() => setShowPast(!pastOpen)} aria-expanded={pastOpen}>
          지난 일정 <b>{pastCount}</b>건 — 아직 완료되지 않은 건<span className="chev">{pastOpen ? '접기 ▴' : '펼치기 ▾'}</span></button>
        {pastOpen && pastDays.map(d => row(d, ' past'))}
      </>}
      {days.map(d => row(d))}
      {offList.length > 0 && <>
        <div className="dgroup">주말·공휴일 접수 <b>{offList.length}</b>건 — 접수 불가일에 잡힌 일정, 조정 필요</div>
        <div className="dday undated">
          {offList.map(r => <NoSlotBtn key={r.id} r={r} on={open === r.id} withDate={holidays[wishDate(r.wish) ?? ''] || '주말'} onClick={() => onToggle(r.id)} />)}
          {openReq(offList) && <div className="ddetail">{detail(openReq(offList)!)}</div>}
        </div>
      </>}
      {undated.length > 0 && <>
        <div className="dgroup">일정 미정 <b>{undated.length}</b>건</div>
        <div className="dday undated">
          {undated.map(r => <NoSlotBtn key={r.id} r={r} on={open === r.id} onClick={() => onToggle(r.id)} />)}
          {openReq(undated) && <div className="ddetail">{detail(openReq(undated)!)}</div>}
        </div>
      </>}
    </div>
  );
}

/** 칸 버튼. team 을 주면 칸 위 오른쪽에 팀 표시(48차: "1팀"/"2팀") */
function SlotBtn({ r, label, on, team = null, apt = false, onClick }: { r: Request; label: string; on: boolean; team?: string | null; apt?: boolean; onClick: () => void }) {
  const u = unitOf(r.addr);
  const an = apt ? aptOf(r.addr).replace(/아파트$/, '') : '';   // 단지가 여럿일 때만 짧은 단지명
  return (
    <button type="button" className={'dslot has ' + pillOf(r.status) + ' st-' + r.status + (on ? ' on' : '') + (team ? ' hasteam' : '')} data-id={r.id} data-team={team ?? undefined} onClick={onClick} aria-expanded={on}
      aria-label={`${label} ${r.addr} ${r.status}${team ? ` ${team}` : ''}`}>
      {team && <span className="tm">{team}</span>}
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
