import { useEffect, useState } from 'react';
import { api } from '../api';
import { DayCloseSheet } from '../components/DayClose';
import { DayGrid, MonthNav } from '../components/DayGrid';
import { ListToolbar, useListTools } from '../components/ListTools';
import RequestCard, { MapLink } from '../components/RequestCard';
import { TIMES } from '../components/RequestFields';
import { RequestForm, type NewPreset } from '../components/RequestForm';
import { TeamPicker, useTechs, useTeams } from '../components/TeamPicker';
import { useVacations } from '../components/Vacations';
import { useMe } from '../lib/auth';
import { useApts, useRequests } from '../lib/data';
import { today } from '../lib/format';
import { crewShort, isOffBooks, onVacation, teamLabel, teamOfRequest, techOff, weeklyOffOn, type ClosedDay, type Request, type Team } from '../lib/types';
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
        teamOf={r => { const t = teamOfRequest(r, tms.teams); return t ? { name: t.name, sort: t.sort } : null; }}
        detail={r => editing && 'id' in editing && editing.id === r.id
          ? <RequestForm key={r.id} target={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload(); }} />
          : <>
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
              <div className="acts" style={{ marginTop: 10 }}><button className="btn sm ghost" onClick={() => setAcceptOf(null)}>취소</button><button className="btn sm" onClick={() => accept(r)}>{r.status === '신규' ? '접수 확정' : '기사 변경 저장'}</button></div>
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

