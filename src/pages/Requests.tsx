import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { DayCloseSheet } from '../components/DayClose';
import { DayGrid, MonthNav } from '../components/DayGrid';
import { MemoEditor } from '../components/JobList';
import { ListToolbar, useListTools } from '../components/ListTools';
import RequestCard, { MapLink } from '../components/RequestCard';
import RequestFields, { DateStrip, EMPTY_FIELDS, MEMO_MAX, PhoneInput, TIMES, parseRequest, toInput, useSlotStatus, validateFields, type ReqFields } from '../components/RequestFields';
import { TeamPicker, teamOf, useTechs } from '../components/TeamPicker';
import { useAptStaff, useVacations } from '../components/Vacations';
import { useMe } from '../lib/auth';
import { addDispatchEvent, googleEnabled, soloTeam } from '../lib/google';
import { useAptNames, useRequests } from '../lib/data';
import { fmtTs, fmtWish, today } from '../lib/format';
import { isOffBooks, onVacation, shortStaffed, type ClosedDay, type ReqStatus, type Request, type RequestInput, type SlotStatus, type Team } from '../lib/types';
import { useUi } from '../lib/ui';

export default function Requests() {
  const me = useMe();
  const admin = me.role === 'admin';
  const { requests, loading, error, reload } = useRequests();
  const { toast, confirm } = useUi();
  const [editing, setEditing] = useState<Request | NewPreset | null>(null);   // Request = 수정, NewPreset = 추가(격자 빈 칸에서 열면 날짜·시간 미리 채움)
  const [open, setOpen] = useState<string | null>(null);   // 세부 카드가 열린 건
  const [memoOf, setMemoOf] = useState<string | null>(null);   // 메모 편집 중인 건
  const [memoBusy, setMemoBusy] = useState(false);
  const [offset, setOffset] = useState(0);   // 날짜 격자 2주 단위 넘기기 (0 = 오늘부터)
  const [holidays, setHolidays] = useState<Record<string, string>>({});   // 공휴일 — 격자에서 주말처럼 숨김(v13 읽기 정책)
  const [closedRows, setClosedRows] = useState<ClosedDay[]>([]);   // 접수 중지일(v15) — v20(40차): 단지별('' = 전체 단지)
  const [closeDay, setCloseDay] = useState<string | null>(null);   // 접수 중지 단지 선택 창이 열린 날짜
  useEffect(() => { api.listHolidays().then(setHolidays).catch(() => setHolidays({})); }, []);
  const loadClosed = () => api.listClosedDays().then(setClosedRows).catch(() => setClosedRows([]));
  useEffect(() => { loadClosed(); }, [requests]);   // 새로고침·변경 때 같이 다시 읽음
  // 33차: 상태 필터(전체·신규·접수완료·출동중 카드 4개) 삭제 — 관리자 목록은 예약중(완료되지 않은 건) 전부. 상단 카드는 현황판과 같은 접수·예약중·완료 3개(숫자만)
  let base = requests.filter(r => r.status !== '완료');   // 완료 건은 격자에 안 보임 — '완료 기록' 탭에서
  if (!admin) base = base.filter(r => r.status === '신규');   // 기사: 접수완료·출동중 건은 '진행 중' 탭에서
  // 검색 · 단지 · 정렬 · 페이지 (기사 화면 검색에는 담당 기사 제외)
  const t = useListTools(base, { withAssignee: admin, defaultSort: 'wish_asc' });   // 검색·단지만 씀(정렬은 날짜 격자가 대신함) — 페이지 대신 2주 단위 격자
  const L = t.all;
  // 40차: 격자의 접수 중지 표시 — 전체 단지 중지(또는 위 단지 필터로 고른 단지의 중지)는 행 전체 "중지", 다른 단지만 막힌 날은 "일부 중지" + 단지명 한 줄
  const closed: Record<string, string> = {}; const partClosed: Record<string, string[]> = {};
  for (const c of closedRows) { if (!c.apt || c.apt === t.apt) closed[c.day] = closed[c.day] || c.reason; }
  for (const c of closedRows) { if (c.apt && !(c.day in closed)) (partClosed[c.day] ??= []).push(c.apt); }
  // 접수 = 삭제되지 않은 모든 신청(예약중 + 완료) · 예약중 = 완료되지 않은 건(신규·접수완료·출동중) · 완료 = 시공 완료 — 현황 탭 단지 카드(전체 기간)와 같은 기준
  const aptNames = useAptNames();
  const counted = requests.filter(r => !isOffBooks(r, aptNames));   // 39차: 등록되지 않은 단지를 수동 추가한 건은 세지 않음(격자에는 그대로 보임)
  const doneCount = counted.filter(r => r.status === '완료').length;
  const sum = { total: counted.length, booked: counted.length - doneCount, done: doneCount };
  const todayCount = requests.filter(r => r.status !== '완료' && r.wish.startsWith(today())).length;   // 오늘 방문 예정

  /** 접수(28차, 2인 1조): 신규 → 접수완료. "접수" 를 누르면 정(기본 = 나)·부(선택) 를 고르는 패널이 열리고 확정하면 저장. 출동은 '진행 중' 탭에서 작업 전 체크리스트를 마친 뒤 */
  const techs = useTechs();
  // 32차: 휴가 — 격자 행에 "휴가 OOO" 한 줄(+ 기사 부족으로 접수가 막힌 단지), 팀 선택에 "휴가" 표시
  const vac = useVacations();
  const aptStaff = useAptStaff();
  const offOn = (day: string) => new Set(techs.filter(t => onVacation(vac.list, t.id, day)).map(t => t.id));
  const dayNote = (d: string) => {
    const off = techs.filter(t => onVacation(vac.list, t.id, d));
    if (!off.length) return null;
    const active = new Set(techs.map(t => t.id));
    const blocked = aptStaff.filter(a => a.active && shortStaffed(a.tech_ids, d, vac.list, active)).map(a => a.name.replace(/아파트$/, ''));
    return { text: `휴가 ${off.map(t => t.name).join(', ')}` + (blocked.length ? ` · 접수 불가 ${blocked.join(', ')}` : ''), block: blocked.length > 0 };
  };
  const [acceptOf, setAcceptOf] = useState<string | null>(null);   // 팀 지정 패널이 열린 건
  const [team, setTeam] = useState<Team>({ lead: { id: me.id, name: me.name }, sub: null });
  const openAccept = (r: Request) => { setTeam({ lead: { id: me.id, name: me.name }, sub: null }); setAcceptOf(acceptOf === r.id ? null : r.id); };
  async function accept(r: Request) {
    if (!team.lead.id) return toast('정(대표) 기사를 선택하세요');
    try {
      await api.setRequestStatus(r.id, '접수완료', team); await reload(); setAcceptOf(null);
      const tm = teamOf({ ...r, assignee_id: team.lead.id, assignee_name: team.lead.name, assignee2_id: team.sub?.id ?? null, assignee2_name: team.sub?.name ?? null }, techs);
      addDispatchEvent(r, tm.lead ? { lead: tm.lead, sub: tm.sub } : soloTeam(me));   // 관리자 캘린더 일정 + 정·부 구글 캘린더 초대 (설정된 경우, 실패해도 무시)
      toast(googleEnabled ? (admin ? '접수완료 · 캘린더에 일정이 초대됩니다' : "'진행 중' 탭에 추가 · 캘린더에 일정이 초대됩니다") : (admin ? '접수완료로 바뀌었습니다' : "'진행 중' 탭에 추가되었습니다"));
    }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  async function del(r: Request) {
    if (!await confirm(`${r.addr} 신청을 삭제할까요?`)) return;
    try { await api.deleteRequest(r.id); await reload(); toast('삭제되었습니다'); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  /** 기사 화면: 메모만 수정 → 항목의 "메모: …" 교체 + 시트 반영 (관리자는 '수정' 폼에 메모 칸이 있음) */
  async function saveMemo(r: Request, extras: string) {
    setMemoBusy(true);
    try { await api.updateRequest(r.id, { extras }); await reload(); toast('메모를 저장했습니다'); setMemoOf(null); }
    catch (e) { toast('실패: ' + (e as Error).message); }
    finally { setMemoBusy(false); }
  }
  /** 저장·수정 뒤 최신 행을 구글 '신청 목록' 시트에 반영 (실패해도 무시) */

  return (
    <section>
      {/* 33차: 달 넘기기를 화면 맨 위로 (격자 안에는 그리지 않음) */}
      <MonthNav className="top" offset={offset} setOffset={o => { setOffset(o); setOpen(null); setMemoOf(null); }} />
      {admin && (
        <div className="stat reqstat" aria-label="신청 요약">
          {/* 33차: 현황판과 같은 3칸 — 접수(예약중 + 완료) · 예약중(신규·접수완료·출동중) · 완료. 숫자만(필터 아님), 아래 격자는 예약중 건 */}
          <div className="k-total"><b>{sum.total}</b><small>접수</small></div>
          <div className="k-booked"><b>{sum.booked}</b><small>예약중</small></div>
          <div className="k-done"><b>{sum.done}</b><small>완료</small></div>
        </div>
      )}
      <ListToolbar t={t} noSort placeholder={admin ? '검색: 동·호수, 연락처, 평형, 기사' : '검색: 동·호수, 연락처, 평형'} />
      <div className="reqsum">
        <span className="note" style={{ margin: 0 }}>{t.filtered ? `${L.length}건 표시` : !loading && !L.length ? (admin ? '표시할 신청이 없습니다 — 신청 페이지·구글 폼으로 접수되면 여기에 표시됩니다' : '새 신청이 없습니다') : admin ? `오늘 방문 ${todayCount}건` : ''}</span>
        <span style={{ flex: 1 }} />
        <button className="btn sm ghost" onClick={async () => { await reload(); toast(`신청 ${requests.length}건`); }}>새로고침</button>
        {admin && <button className="btn sm" onClick={() => setEditing(editing && !('id' in editing) ? null : {})}>＋ 신청 추가</button>}
      </div>
      {/* 29차: 폼은 누른 자리 근처에 — 카드 "수정" 은 그 카드 자리(detail), 빈 칸 추가는 그 날 행 아래(rowExtra). 상단 "신청 추가" 버튼으로 연 폼만 여기 */}
      {editing && !('id' in editing) && !editing.date && <RequestForm key="new-top" target={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload(); }} />}
      {error && <div className="warn">신청 목록을 불러오지 못했습니다: {error}</div>}
      {loading && !requests.length && <div className="loading">불러오는 중…</div>}
      {/* 날짜 행(월/일·요일) + 시간대 4칸 격자 — 시공이 있는 칸을 누르면 그 날 아래 세부 카드. 빈 평일도 표시(주말 제외), 2주 단위 ‹ › */}
      <DayGrid items={L} open={open} offset={offset} holidays={holidays} closed={closed} partClosed={partClosed} dayNote={dayNote} nav={false}
        onDateClick={admin ? d => setCloseDay(d) : undefined}
        onEmptyClick={admin ? (d, time) => { setEditing({ date: d, time }); setOpen(null); } : undefined}
        setOffset={o => { setOffset(o); setOpen(null); setMemoOf(null); }}
        onToggle={id => { setOpen(open === id ? null : id); setMemoOf(null); setAcceptOf(null); if (editing && 'id' in editing && editing.id !== id) setEditing(null); }}
        rowExtra={d => editing && !('id' in editing) && editing.date === d
          ? <RequestForm key={'new|' + d + '|' + (editing.time ?? '')} target={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload(); }} />
          : null}
        detail={(r, info) => editing && 'id' in editing && editing.id === r.id
          ? <RequestForm key={r.id} target={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload(); }} />
          : <>
          {info.clashWith && <div className="warn dclash">⚠ 같은 시간대에 먼저 접수된 건이 있습니다: <b>{info.clashWith.addr}</b> (신청 {fmtTs(info.clashWith.submitted_at)}) — 고객과 협의해 {admin ? (r.status === '신규' ? '아래 "수정"에서 ' : "기사 '진행 중' 탭 일정 수정으로 ") : '관리자가 '}시공 일정을 조정하세요</div>}
          {admin && isOffBooks(r, aptNames) && <div className="note offnote">미등록 단지 수동 추가 건 — 현황·통계·기사 실적에는 들어가지 않습니다</div>}
          <RequestCard r={r} showAssignee={admin} actions={admin ? <>
            <MapLink addr={r.addr} />
            <button className="btn sm ghost" onClick={() => setEditing(r)}>수정</button>
            <button className="btn sm danger" onClick={() => del(r)}>삭제</button>
          </> : <>
            {r.status === '신규' && <button className="btn sm full" onClick={() => openAccept(r)} aria-expanded={acceptOf === r.id}>{acceptOf === r.id ? '접수 취소' : '접수'}</button>}
            <button className="btn sm ghost" onClick={() => setMemoOf(memoOf === r.id ? null : r.id)}>{memoOf === r.id ? '메모 취소' : '메모 수정'}</button>
            <MapLink addr={r.addr} />
          </>} />
          {acceptOf === r.id && r.status === '신규' && (
            <div className="card acceptpanel">
              <div className="note" style={{ marginTop: 0 }}>출동 팀을 정하고 접수합니다. 혼자 출동하면 부는 비워 두세요.</div>
              <TeamPicker techs={techs} team={team} onChange={setTeam} offIds={offOn(r.wish.slice(0, 10))} />
              <div className="row" style={{ marginTop: 10 }}><button className="btn sm" onClick={() => accept(r)}>접수 확정</button><button className="btn sm ghost" onClick={() => setAcceptOf(null)}>취소</button></div>
            </div>
          )}
          {memoOf === r.id && <MemoEditor r={r} busy={memoBusy} onSave={x => saveMemo(r, x)} onCancel={() => setMemoOf(null)} />}
        </>} />
      {/* 40차: 날짜 박스를 누르면 — 그 날 접수를 중지할 단지 선택(전체 단지 / 단지별) */}
      {admin && closeDay && <DayCloseSheet key={closeDay} day={closeDay} rows={closedRows.filter(c => c.day === closeDay)}
        apts={aptStaff.filter(a => a.active).map(a => a.name)}
        pending={apt => requests.filter(r => r.status !== '완료' && r.wish.startsWith(closeDay) && (!apt || r.addr === apt || r.addr.startsWith(apt + ' '))).length}
        onClose={() => setCloseDay(null)}
        onSaved={async msg => { await loadClosed(); setCloseDay(null); toast(msg); }} />}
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
  const offIds = new Set(techs.filter(t => pickDay && onVacation(vac.list, t.id, pickDay)).map(t => t.id));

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
      // 정 기사를 새로 지정해 접수완료가 되면 캘린더 일정(정·부 초대)
      if (lead && st === '접수완료' && (isNew || r!.status === '신규' || r!.assignee_id !== lead.id)) {
        const tm = teamOf({ ...(r ?? ({} as Request)), ...input, id, assignee_id: lead.id, assignee_name: lead.name, assignee2_id: team.sub?.id ?? null, assignee2_name: team.sub?.name ?? null, submitted_at: r?.submitted_at ?? new Date().toISOString() } as Request, techs);
        if (tm.lead) void addDispatchEvent({ ...(r ?? ({} as Request)), ...input, id, submitted_at: r?.submitted_at ?? new Date().toISOString() } as Request, { lead: tm.lead, sub: tm.sub });
      }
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
