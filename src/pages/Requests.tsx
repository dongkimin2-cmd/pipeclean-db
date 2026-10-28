import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { DayCloseSheet } from '../components/DayClose';
import { DayGrid, MonthNav } from '../components/DayGrid';
import { ListToolbar, useListTools } from '../components/ListTools';
import RequestCard, { MapLink } from '../components/RequestCard';
import RequestFields, { DateStrip, EMPTY_FIELDS, MEMO_MAX, PhoneInput, TIMES, parseRequest, toInput, useSlotStatus, validateFields, type ReqFields } from '../components/RequestFields';
import { TeamPicker, useTechs, useTeams } from '../components/TeamPicker';
import { useVacations } from '../components/Vacations';
import { useMe } from '../lib/auth';
import { useApts, useRequests } from '../lib/data';
import { fmtTs, fmtWish, today } from '../lib/format';
import { crewShort, isOffBooks, onVacation, teamLabel, teamOfRequest, techOff, weeklyOffOn, type ClosedDay, type ReqStatus, type Request, type RequestInput, type SlotStatus, type Team } from '../lib/types';
import { useUi } from '../lib/ui';

/** 신청 목록 — 41차부터 **관리자 전용**. 관리자가 신규 건에 출동 기사(정·부)를 지정하면 접수완료가 되고, 지정된 기사의 '내 일정' 탭에 나타남.
 *  관리자도 출동하므로 "내가 접수" 로 자기를 정으로 지정할 수 있음(→ 관리자의 '내 일정' 탭). 기사 화면에는 이 탭이 없음 */
export default function Requests() {
  const me = useMe();
  const { requests, loading, error, reload } = useRequests();
  const { toast, confirm } = useUi();
  const [editing, setEditing] = useState<Request | NewPreset | null>(null);   // Request = 수정, NewPreset = 추가(격자 빈 칸에서 열면 날짜·시간 미리 채움)
  const [open, setOpen] = useState<string | null>(null);   // 세부 카드가 열린 건
  const [offset, setOffset] = useState(0);   // 날짜 격자 달 단위 넘기기 (0 = 이번 달)
  const [holidays, setHolidays] = useState<Record<string, string>>({});   // 공휴일 — 격자에서 주말처럼 숨김(v13 읽기 정책)
  const [closedRows, setClosedRows] = useState<ClosedDay[]>([]);   // 접수 중지일(v15) — v20(40차): 단지별('' = 전체 단지)
  const [closeDay, setCloseDay] = useState<string | null>(null);   // 접수 중지 단지 선택 창이 열린 날짜
  const [closeSlot, setCloseSlot] = useState<{ day: string; time: string } | null>(null);   // 43차: 빈 시간대 칸을 눌러 연 창(그 시간대만 중지 / 신청 추가)
  useEffect(() => { api.listHolidays().then(setHolidays).catch(() => setHolidays({})); }, []);
  const loadClosed = () => api.listClosedDays().then(setClosedRows).catch(() => setClosedRows([]));
  useEffect(() => { loadClosed(); }, [requests]);   // 새로고침·변경 때 같이 다시 읽음
  // 33차: 격자는 예약중(완료되지 않은 건) 전부. 상단 카드는 현황판과 같은 접수·예약중·완료 3개(숫자만)
  const base = requests.filter(r => r.status !== '완료');   // 완료 건은 격자에 안 보임 — '완료 기록' 탭에서
  const t = useListTools(base, { withAssignee: true, defaultSort: 'wish_asc' });   // 검색·단지만 씀(정렬은 날짜 격자가 대신함)
  const L = t.all;
  // 40차: 격자의 접수 중지 표시 — 전체 단지 중지(또는 위 단지 필터로 고른 단지의 중지)는 행 전체 "중지", 다른 단지만 막힌 날은 "일부 중지" + 단지명 한 줄
  //  43차(v22): 하루 전체 줄(slot '')만 날짜 표시에, 시간대 줄은 slotClosed(빈 칸 "중지"/"일부 중지")로
  const dayRows = closedRows.filter(c => !c.slot), slotRows = closedRows.filter(c => !!c.slot);
  const closed: Record<string, string> = {}; const partClosed: Record<string, string[]> = {};
  for (const c of dayRows) { if (!c.apt || c.apt === t.apt) closed[c.day] = closed[c.day] || c.reason; }
  for (const c of dayRows) { if (c.apt && !(c.day in closed)) (partClosed[c.day] ??= []).push(c.apt); }
  const slotClosed: Record<string, { all: boolean; apts: string[] }> = {};
  for (const c of slotRows) { const k = c.day + '|' + c.slot; const x = (slotClosed[k] ??= { all: false, apts: [] }); if (!c.apt || c.apt === t.apt) x.all = true; else x.apts.push(c.apt); }
  // 접수 = 삭제되지 않은 모든 신청(예약중 + 완료) · 예약중 = 완료되지 않은 건(신규·접수완료·출동중) · 완료 = 시공 완료 — 현황 탭 단지 카드(전체 기간)와 같은 기준
  const apts = useApts();
  const aptNames = apts ? apts.map(a => a.name) : null;
  const counted = requests.filter(r => !isOffBooks(r, aptNames));   // 39차: 등록되지 않은 단지를 수동 추가한 건은 세지 않음(격자에는 그대로 보임)
  const doneCount = counted.filter(r => r.status === '완료').length;
  const sum = { total: counted.length, booked: counted.length - doneCount, done: doneCount };
  const todayCount = requests.filter(r => r.status !== '완료' && r.wish.startsWith(today())).length;   // 오늘 방문 예정
  const waitCount = requests.filter(r => r.status === '신규').length;   // 기사 지정을 기다리는 건

  const techs = useTechs();
  // 45차(v24): 출동 팀 — 카드에 팀 배지, 신규 카드 "자동 배정" 버튼(단지 우선순위 순, 서버 admin_auto_assign)
  const tms = useTeams();
  useEffect(() => { void tms.reload(); }, [requests]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [autoBusy, setAutoBusy] = useState<string | null>(null);
  async function autoAssign(r: Request) {
    setAutoBusy(r.id);
    try {
      const res = await api.autoAssign(r.id); await reload();
      if (res.assigned) toast(`${res.team_name} 에 자동 배정 — 정 ${res.lead}${res.sub ? ` · 부 ${res.sub}` : ''} (접수완료)`);
      else { setAcceptOf(null); toast(`자동 배정할 수 있는 팀이 없습니다 — ${res.reason || '사유 없음'}. 아래 "기사 지정" 으로 직접 지정하세요`); }
    } catch (e) { toast('실패: ' + (e as Error).message); }
    finally { setAutoBusy(null); }
  }
  /** 수동 지정 패널 경고(45차): 고른 정·부가 그 날 **다른 단지** 일정이 있으면 — 자동 배정은 이런 팀을 건너뛰지만 수동 지정은 관리자 판단으로 저장 가능 */
  const otherAptOn = (r: Request, ids: (string | null | undefined)[]) => {
    const day = r.wish.slice(0, 10), apt = aptNames?.find(n => r.addr === n || r.addr.startsWith(n + ' '));
    const aptOf = (a: string) => aptNames?.find(n => a === n || a.startsWith(n + ' ')) ?? a;
    return requests.filter(x => x.id !== r.id && x.status !== '신규' && x.wish.slice(0, 10) === day && ids.some(id => id && (x.assignee_id === id || x.assignee2_id === id)) && aptOf(x.addr) !== (apt ?? r.addr)).map(x => aptOf(x.addr));
  };
  // 32차 → 41차: 휴가 — 격자 행에 "휴가 OOO" 한 줄. 출동 가능 기사(승인된 기사·관리자 전체)가 2명 미만인 날은 전체 단지 접수 불가(v21 crew_short)
  const vac = useVacations();
  useEffect(() => { vac.reload(); }, [requests]);   // eslint-disable-line react-hooks/exhaustive-deps — 새로고침·변경 때 휴가도 다시 읽음(기사가 방금 넣은 휴가가 지정 목록에 바로 반영되게)
  const crew = techs.map(x => x.id);
  const offOn = (day: string, slot?: string) => new Set(techs.filter(x => techOff(vac.list, vac.offs, x.id, day, slot)).map(x => x.id));   // 47차: 휴가 + 요일 휴무(그 시간대)
  const dayNote = (d: string) => {
    const off = techs.filter(x => onVacation(vac.list, x.id, d));
    const woff = techs.filter(x => !onVacation(vac.list, x.id, d) && weeklyOffOn(vac.offs, x.id, d));   // 47차: 하루 전체 요일 휴무
    const soff = TIMES.map(t => ({ t, names: techs.filter(x => !onVacation(vac.list, x.id, d) && !weeklyOffOn(vac.offs, x.id, d) && weeklyOffOn(vac.offs, x.id, d, t)).map(x => x.name) })).filter(x => x.names.length);   // 시간대 휴무
    if (!off.length && !woff.length && !soff.length) return null;
    const short = crewShort(crew, d, vac.list, vac.offs);
    const shortSlots = short ? [] : TIMES.filter(t => crewShort(crew, d, vac.list, vac.offs, t));
    const parts = [off.length ? `휴가 ${off.map(x => x.name).join(', ')}` : '', woff.length ? `요일 휴무 ${woff.map(x => x.name).join(', ')}` : '',
      ...soff.map(x => `${x.t.replace(/^(\d{1,2}):00~(\d{1,2}):00$/, '$1~$2시')} 휴무 ${x.names.join(', ')}`)].filter(Boolean);
    return { text: parts.join(' · ') + (short ? ' · 전체 단지 접수 불가(출동 가능 기사 2명 미만)' : shortSlots.length ? ` · ${shortSlots.map(t => t.replace(/^(\d{1,2}):00~(\d{1,2}):00$/, '$1~$2시')).join('·')} 접수 불가(기사 부족)` : ''), block: short };
  };
  /** 기사 지정(41차): 관리자가 신규 건에 정·부를 정하면 접수완료 → 그 기사의 '내 일정' 에 표시. "내가 접수" 는 정 = 나로 채운 같은 패널.
   *  접수완료 건은 "기사 변경" 으로 같은 패널을 열어 팀을 바꿈. 그 날 휴가인 기사는 목록에 나오지 않음. 45차: 캘린더 연동 없음 — 일정은 '내 일정' 탭에서만 */
  const [acceptOf, setAcceptOf] = useState<string | null>(null);   // 기사 지정 패널이 열린 건
  const [team, setTeam] = useState<Team>({ lead: { id: null, name: null }, sub: null });
  const openAccept = (r: Request, mine = false) => {
    setTeam(mine ? { lead: { id: me.id, name: me.name }, sub: null }
      : r.assignee_id ? { lead: { id: r.assignee_id, name: r.assignee_name }, sub: r.assignee2_id ? { id: r.assignee2_id, name: r.assignee2_name ?? null } : null }
      : { lead: { id: null, name: null }, sub: null });
    setAcceptOf(r.id); void vac.reload();   // 지정 직전에 휴가 목록을 한 번 더 읽음
  };
  async function accept(r: Request) {
    if (!team.lead.id) return toast('정(대표) 기사를 선택하세요');
    const change = r.status !== '신규';
    try {
      await api.setRequestStatus(r.id, '접수완료', team); await reload(); setAcceptOf(null);
      const next = { ...r, assignee_id: team.lead.id, assignee_name: team.lead.name, assignee2_id: team.sub?.id ?? null, assignee2_name: team.sub?.name ?? null };
      const who = teamLabel(next);
      toast(change ? `담당 기사를 바꿨습니다 — ${who}` : team.lead.id === me.id ? `접수완료 — '내 일정' 에 추가되었습니다${team.sub?.name ? ` (부 ${team.sub.name})` : ''}` : `접수완료 — ${who} 기사에게 배정했습니다`);
    }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  async function del(r: Request) {
    if (!await confirm(`${r.addr} 신청을 삭제할까요?`)) return;
    try { await api.deleteRequest(r.id); await reload(); toast('삭제되었습니다'); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }

  return (
    <section>
      {/* 33차: 달 넘기기를 화면 맨 위로 (격자 안에는 그리지 않음) */}
      <MonthNav className="top" offset={offset} setOffset={o => { setOffset(o); setOpen(null); setAcceptOf(null); }} />
      <div className="stat reqstat" aria-label="신청 요약">
        {/* 33차: 현황판과 같은 3칸 — 접수(예약중 + 완료) · 예약중(신규·접수완료·출동중) · 완료. 숫자만(필터 아님), 아래 격자는 예약중 건 */}
        <div className="k-total"><b>{sum.total}</b><small>접수</small></div>
        <div className="k-booked"><b>{sum.booked}</b><small>예약중</small></div>
        <div className="k-done"><b>{sum.done}</b><small>완료</small></div>
      </div>
      <ListToolbar t={t} noSort placeholder="검색: 동·호수, 연락처, 평형, 기사" />
      <div className="reqsum">
        <span className="note" style={{ margin: 0 }}>{t.filtered ? `${L.length}건 표시` : !loading && !L.length ? '표시할 신청이 없습니다 — 신청 페이지·구글 폼으로 접수되면 여기에 표시됩니다' : <>오늘 방문 {todayCount}건{waitCount > 0 && <> · <b className="waitcnt">기사 지정 대기 {waitCount}건</b></>}</>}</span>
        <span style={{ flex: 1 }} />
        <button className="btn sm ghost" onClick={async () => { await reload(); toast(`신청 ${requests.length}건`); }}>새로고침</button>
        <button className="btn sm" onClick={() => setEditing(editing && !('id' in editing) ? null : {})}>＋ 신청 추가</button>
      </div>
      {/* 29차: 폼은 누른 자리 근처에 — 카드 "수정" 은 그 카드 자리(detail), 빈 칸 추가는 그 날 행 아래(rowExtra). 상단 "신청 추가" 버튼으로 연 폼만 여기 */}
      {editing && !('id' in editing) && !editing.date && <RequestForm key="new-top" target={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload(); }} />}
      {error && <div className="warn">신청 목록을 불러오지 못했습니다: {error}</div>}
      {loading && !requests.length && <div className="loading">불러오는 중…</div>}
      {/* 날짜 행(월/일·요일) + 시간대 격자 — 시공이 있는 칸을 누르면 그 날 아래 세부 카드. 빈 평일도 표시(주말·공휴일 제외), 달 단위 ‹ › */}
      <DayGrid items={L} open={open} offset={offset} holidays={holidays} closed={closed} partClosed={partClosed} slotClosed={slotClosed} dayNote={dayNote} nav={false}
        onDateClick={d => setCloseDay(d)}
        onEmptyClick={(d, time) => { setCloseSlot({ day: d, time }); setOpen(null); }}
        setOffset={o => { setOffset(o); setOpen(null); setAcceptOf(null); }}
        onToggle={id => { setOpen(open === id ? null : id); setAcceptOf(null); if (editing && 'id' in editing && editing.id !== id) setEditing(null); }}
        rowExtra={d => editing && !('id' in editing) && editing.date === d
          ? <RequestForm key={'new|' + d + '|' + (editing.time ?? '')} target={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload(); }} />
          : null}
        detail={(r, info) => editing && 'id' in editing && editing.id === r.id
          ? <RequestForm key={r.id} target={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload(); }} />
          : <>
          {info.clashWith && <div className="warn dclash">⚠ 같은 시간대에 먼저 접수된 건이 있습니다: <b>{info.clashWith.addr}</b> (신청 {fmtTs(info.clashWith.submitted_at)}) — 고객과 협의해 아래 "수정"에서 시공 일정을 조정하세요</div>}
          {isOffBooks(r, aptNames) && <div className="note offnote">미등록 단지 수동 추가 건 — 현황·통계·기사 실적에는 들어가지 않습니다</div>}
          <RequestCard r={r} showAssignee team={teamOfRequest(r, tms.teams)} actions={<>
            {r.status === '신규' && <>
              {tms.teams.length > 0 && <button className="btn sm auto" onClick={() => autoAssign(r)} disabled={autoBusy === r.id}>{autoBusy === r.id ? '배정 중…' : '자동 배정'}</button>}
              <button className="btn sm" onClick={() => acceptOf === r.id ? setAcceptOf(null) : openAccept(r)} aria-expanded={acceptOf === r.id}>기사 지정</button>
              <button className="btn sm ghost mine" onClick={() => openAccept(r, true)}>내가 접수</button>
            </>}
            {r.status === '접수완료' && <button className="btn sm ghost" onClick={() => acceptOf === r.id ? setAcceptOf(null) : openAccept(r)} aria-expanded={acceptOf === r.id}>기사 변경</button>}
            <MapLink addr={r.addr} />
            <button className="btn sm ghost" onClick={() => { setAcceptOf(null); setEditing(r); }}>수정</button>
            <button className="btn sm danger" onClick={() => del(r)}>삭제</button>
          </>} />
          {acceptOf === r.id && r.status !== '출동중' && (
            <div className="card acceptpanel">
              <div className="note" style={{ marginTop: 0 }}>{r.status === '신규'
                ? '출동할 기사를 지정하면 접수완료로 바뀌고, 지정된 기사의 \'내 일정\' 에 표시됩니다. 혼자 출동하면 부는 비워 두세요.'
                : '담당 기사를 바꾸면 새로 지정된 기사의 \'내 일정\' 으로 옮겨집니다.'}</div>
              <TeamPicker techs={techs} team={team} onChange={setTeam} offIds={offOn(r.wish.slice(0, 10), r.wish.slice(11).trim() || undefined)} />
              {otherAptOn(r, [team.lead.id, team.sub?.id]).length > 0 && <div className="warn teamother">⚠ 이 기사는 같은 날 다른 단지({Array.from(new Set(otherAptOn(r, [team.lead.id, team.sub?.id]))).join(', ')}) 일정이 있습니다 — 하루에 한 단지만 맡기려면 다른 기사를 고르세요 (그대로 저장할 수도 있습니다)</div>}
              <div className="row" style={{ marginTop: 10 }}><button className="btn sm" onClick={() => accept(r)}>{r.status === '신규' ? '접수 확정' : '기사 변경 저장'}</button><button className="btn sm ghost" onClick={() => setAcceptOf(null)}>취소</button></div>
            </div>
          )}
        </>} />
      {/* 40차: 날짜 박스를 누르면 — 그 날 접수를 중지할 단지 선택(전체 단지 / 단지별) */}
      {closeDay && <DayCloseSheet key={closeDay} day={closeDay} rows={dayRows.filter(c => c.day === closeDay)}
        apts={(apts ?? []).filter(a => a.active).map(a => a.name)}
        pending={apt => requests.filter(r => r.status !== '완료' && r.wish.startsWith(closeDay) && (!apt || r.addr === apt || r.addr.startsWith(apt + ' '))).length}
        onClose={() => setCloseDay(null)}
        onSaved={async msg => { await loadClosed(); setCloseDay(null); toast(msg); }} />}
      {/* 43차: 빈 시간대 칸을 누르면 — 그 시간대만 접수 중지(전체 단지 / 단지별) 또는 그 시간대로 신청 추가 */}
      {closeSlot && <DayCloseSheet key={closeSlot.day + '|' + closeSlot.time} day={closeSlot.day} slot={closeSlot.time} rows={slotRows.filter(c => c.day === closeSlot.day && c.slot === closeSlot.time)}
        apts={(apts ?? []).filter(a => a.active).map(a => a.name)}
        pending={apt => requests.filter(r => r.status !== '완료' && r.wish === closeSlot.day + ' ' + closeSlot.time && (!apt || r.addr === apt || r.addr.startsWith(apt + ' '))).length}
        onClose={() => setCloseSlot(null)}
        onAdd={() => { setEditing({ date: closeSlot.day, time: closeSlot.time }); setCloseSlot(null); }}
        onSaved={async msg => { await loadClosed(); setCloseSlot(null); toast(msg); }} />}
    </section>
  );
}

/* ---- 관리자: 신청 추가/수정 폼 — 고객 신청 페이지와 같은 입력 칸(components/RequestFields) + 상태·담당·메모 ---- */
/** 추가 폼 미리 채움 — 격자 빈 칸에서 열면 그 날짜·시간대 */
interface NewPreset { date?: string; time?: string }
function RequestForm({ target, onClose, onSaved }: { target: Request | NewPreset; onClose: () => void; onSaved: (id: string) => void }) {
  const isNew = !('id' in target);
  const r = isNew ? null : target as Request;
  const preset = isNew ? target as NewPreset : {};
  const { toast } = useUi();
  const techs = useTechs();
  const [f, setF] = useState<ReqFields>(r ? parseRequest(r) : { ...EMPTY_FIELDS, date: preset.date ?? '', time: preset.time ?? '' });
  // 옛 형식(단지명+동·호수로 안 읽히는 주소)이거나 등록 단지가 아닌 주소 → "직접 입력" 모드로 연다 (28차)
  const legacy = !!r && (!f.dong || !f.ho) && !!r.addr;
  // 29차: 새로 추가할 때는 "직접 입력"(모든 칸 수동) 이 기본, 등록 단지 건을 수정할 때만 "등록 단지" 로 열림
  const [mode, setMode] = useState<'list' | 'direct'>(isNew || legacy ? 'direct' : 'list');
  const [d, setD] = useState<DirectFields>(r ? parseDirect(r) : { addr: '', phone: '', size: '', date: preset.date ?? '', time: preset.time ?? '', memo: '' });
  const formRef = useRef<HTMLFormElement>(null);
  // 격자 칸에서 열린 폼은 화면 위쪽에 있으므로 폼으로 스크롤
  useEffect(() => { formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, []);   // 29차: 폼이 누른 자리 근처에 열리므로 화면 밖이면 살짝만 끌어옴
  const [status, setStatus] = useState<ReqStatus>(r?.status ?? '신규');
  // 28차: 담당 기사 정·부 — 둘 다 선택(혼자 출동도 있음). 정을 고르면 신규 → 접수완료
  const [team, setTeam] = useState<Team>({ lead: { id: r?.assignee_id ?? null, name: r?.assignee_name ?? null }, sub: r?.assignee2_id ? { id: r.assignee2_id, name: r.assignee2_name ?? null } : null });
  const [busy, setBusy] = useState(false);
  const slot = useSlotStatus(mode === 'list' ? f.date : d.date, mode === 'list' ? f.apt : '');
  const vac = useVacations();   // 32차: 고른 날짜에 휴가인 기사는 팀 선택에 "휴가" 표시
  const pickDay = mode === 'list' ? f.date : d.date;
  const pickTime = mode === 'list' ? f.time : d.time;
  const offIds = new Set(techs.filter(t => pickDay && techOff(vac.list, vac.offs, t.id, pickDay, pickTime || undefined)).map(t => t.id));   // 47차: 요일 휴무(그 시간대)도

  async function submit(e: FormEvent) {
    e.preventDefault();
    let input: RequestInput;
    if (mode === 'list') { const v = validateFields(f); if (v) return toast(v); input = toInput(f, { keepExtras: r?.extras }); }
    else { const v = validateDirect(d); if (v) return toast(v); input = toDirectInput(d, r?.extras); }
    const lead = team.lead.id ? team.lead : null;
    const st: ReqStatus = status === '신규' && lead ? '접수완료' : status;
    const assign = st === '신규' || !lead
      ? { assignee_id: null, assignee_name: null, assignee2_id: null, assignee2_name: null }
      : { assignee_id: lead.id, assignee_name: lead.name, assignee2_id: team.sub?.id ?? null, assignee2_name: team.sub?.name ?? null };
    setBusy(true);
    try {
      let id = r?.id ?? '';
      if (isNew) { id = (await api.createRequest(input)).id; if (st !== '신규') await api.updateRequest(id, { status: st, ...assign }); }
      else await api.updateRequest(r!.id, { ...input, status: st, ...assign });
      toast(isNew ? (st === '접수완료' ? `신청이 추가되고 ${lead!.name} 기사에게 배정되었습니다` : '신청이 추가되었습니다') : '수정되었습니다'); onSaved(id);
    } catch (ex) { toast('실패: ' + (ex as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <form className="card narrow" onSubmit={submit} noValidate ref={formRef}>
      <h3>{isNew ? '신청 수동 추가' : '신청 수정'}{isNew && preset.date && <small className="preset"> — {fmtWish(preset.date)} {preset.time}</small>}</h3>
      <div className="modetabs" role="tablist" aria-label="입력 방식">
        <button type="button" role="tab" aria-selected={mode === 'list'} className={mode === 'list' ? 'on' : ''} onClick={() => setMode('list')}>등록 단지</button>
        <button type="button" role="tab" aria-selected={mode === 'direct'} className={mode === 'direct' ? 'on' : ''} onClick={() => setMode('direct')}>직접 입력 (미등록 단지·주택)</button>
      </div>
      {legacy && mode === 'list' && <div className="warn">기존 주소 "{r!.addr}" 는 동·호수 형식으로 읽지 못했습니다. "직접 입력" 으로 그대로 두거나 아래에 다시 입력하세요.</div>}
      {mode === 'list'
        ? <RequestFields f={f} setF={setF} status={slot.status} statusBusy={slot.busy} enforce={false} autoFocus={isNew} />
        : <><DirectInput d={d} setD={setD} status={slot.status} /><p className="note offnote" style={{ margin: '-4px 0 10px' }}>등록되지 않은 단지·주택으로 추가한 건은 현황·통계·기사 실적에 들어가지 않습니다(등록 단지명으로 시작하는 주소는 반영).</p></>}
      <div className="two" style={{ marginBottom: 10 }}>
        <div><label>상태</label><select value={status} onChange={e => setStatus(e.target.value as ReqStatus)} aria-label="상태"><option>신규</option><option>접수완료</option><option>출동중</option></select></div>
        <div className="note" style={{ alignSelf: 'end', margin: 0 }}>{team.lead.id ? (status === '신규' ? '정 기사를 지정하면 저장 때 접수완료로 바뀝니다' : '') : '기사를 지정하지 않으면 신청 목록에 신규로 남습니다'}</div>
      </div>
      <TeamPicker techs={techs} team={team} onChange={setTeam} leadLabel="담당 기사 정 (선택)" subLabel="부 (동행, 선택)" offIds={offIds} />
      <div className="row" style={{ marginTop: 12 }}><button className="btn sm" type="submit" disabled={busy}>저장</button><button className="btn sm ghost" type="button" onClick={onClose}>취소</button></div>
    </form>
  );
}

/* ---- 직접 입력(28차): 등록되지 않은 단지·주택 — 주소·연락처 자유 입력, 평형·가격은 글자 그대로(선택), 시간은 미정 가능 ---- */
interface DirectFields { addr: string; phone: string; size: string; date: string; time: string; memo: string }
function parseDirect(r: Request): DirectFields {
  const w = /^(\d{4}-\d{2}-\d{2})(?:\s+(\S+))?/.exec(r.wish);
  const sz = /평형·가격:\s*([^·]+)/.exec(r.extras); const mm = /메모:\s*(.+)$/.exec(r.extras);
  return { addr: r.addr, phone: r.phone, size: sz ? sz[1].trim() : '', date: w ? w[1] : '', time: w?.[2] ?? '', memo: mm ? mm[1].trim() : '' };
}
function validateDirect(d: DirectFields): string | null {
  if (d.addr.trim().length < 2) return '주소를 입력하세요 (예: 평촌동 123-4 단독주택, OO빌라 201호)';
  const digits = d.phone.replace(/\D/g, '');
  if (digits.length !== 11 || !/^010/.test(digits)) return '연락처 8자리를 모두 입력하세요 (010-0000-0000)';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return '시공 날짜를 선택하세요';
  return null;
}
function toDirectInput(d: DirectFields, keepExtras?: string): RequestInput {
  const parts: string[] = [];
  const size = d.size.replace(/\s+/g, ' ').trim(); if (size) parts.push('평형·가격: ' + size);
  (keepExtras ?? '').split(' · ').map(s => s.trim()).filter(s => s && !/^(평형·가격|메모):/.test(s)).forEach(s => parts.push(s));
  const memo = d.memo.replace(/\s+/g, ' ').trim().slice(0, MEMO_MAX); if (memo) parts.push('메모: ' + memo);
  return { name: '', phone: d.phone, addr: d.addr.replace(/\s+/g, ' ').trim(), wish: d.time ? `${d.date} ${d.time}` : d.date, extras: parts.join(' · ') };
}
function DirectInput({ d, setD, status }: { d: DirectFields; setD: (d: DirectFields) => void; status: SlotStatus | null }) {
  const set = (k: keyof DirectFields, v: string) => setD({ ...d, [k]: v });
  return (
    <div className="direct">
      <div className="field"><label>주소 <span className="req-mark">*</span></label>
        <input value={d.addr} onChange={e => set('addr', e.target.value)} placeholder="예: 안양시 동안구 평촌동 123-4 OO빌라 201호" aria-label="주소 직접 입력" autoFocus /></div>
      <div className="field"><label>연락처 <span className="req-mark">*</span></label><PhoneInput value={d.phone} onChange={v => set('phone', v)} /></div>
      <div className="field"><label>평형·가격 <span style={{ fontWeight: 400 }}>(선택, 글자 그대로 저장)</span></label>
        <input value={d.size} onChange={e => set('size', e.target.value)} placeholder="예: 32평형 수도+난방배관(380,000원)" aria-label="평형·가격 직접 입력" /></div>
      <div className="field"><label>시공 날짜 <span className="req-mark">*</span></label>
        <DateStrip value={d.date} onChange={v => set('date', v)} enforce={false} />
        <input type="date" value={d.date} onChange={e => set('date', e.target.value)} aria-label="시공 날짜 직접 입력" style={{ marginTop: 6 }} />
        {status?.closed && <div className="slot-closed">{status.closed} — 관리자는 그대로 저장할 수 있습니다</div>}</div>
      <fieldset className="field opts"><legend>시간대 <span style={{ fontWeight: 400 }}>(선택)</span></legend>
        <div className="optgrid">
          {['', ...TIMES].map(t => <label key={t || 'none'} className={'opt' + (d.time === t ? ' on' : '')}><input type="radio" name="dtime" value={t} checked={d.time === t} onChange={() => set('time', t)} />{t || '시간 미정'}</label>)}
        </div></fieldset>
      <div className="field"><label>메모 <span style={{ fontWeight: 400 }}>(선택)</span></label>
        <textarea value={d.memo} onChange={e => set('memo', e.target.value)} maxLength={MEMO_MAX} rows={2} placeholder="특이사항" aria-label="메모 직접 입력" /></div>
    </div>
  );
}
