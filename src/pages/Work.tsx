import { useEffect, useState } from 'react';
import { api } from '../api';
import Checklist from '../components/Checklist';
import { DayGrid, MonthNav, addDays } from '../components/DayGrid';
import { splitMemo, withMemo } from '../components/JobList';
import { ListToolbar, useListTools } from '../components/ListTools';
import RequestCard, { MapLink } from '../components/RequestCard';
import { TIMES } from '../components/RequestFields';
import { useMe } from '../lib/auth';
import { useRequests } from '../lib/data';
import { today } from '../lib/format';
import { addDispatchEvent, soloTeam } from '../lib/google';
import { teamOf, useTechs } from '../components/TeamPicker';
import { fmtRange, mdw, useVacations } from '../components/Vacations';
import type { ChecklistKind } from '../lib/checklist';
import { crewShort, type Request } from '../lib/types';
import { useUi } from '../lib/ui';

/** 내 일정: 관리자가 나를 정 또는 부로 지정한 건(접수완료·출동중). 41차부터 기사는 스스로 접수하지 않음 — 관리자가 신청 목록에서 지정 */
export function useMyWork() {
  const me = useMe();
  const { requests } = useRequests();
  return requests.filter(r => (r.status === '접수완료' || r.status === '출동중') && (r.assignee_id === me.id || r.assignee2_id === me.id || (!r.assignee_id && r.assignee_name === me.name)));   // 28차: 부 기사에게도 보임
}

/** 내 일정 탭(41차) — 신청 목록과 같은 **날짜 행 + 시간대 격자**(components/DayGrid, 한 화면 = 한 달)에 내게 지정된 건만. 칸을 누르면 그 날 아래 세부 카드.
 *  접수완료: [출동] → 작업 전 체크 → 출동중 · 출동중: [완료] → 작업 후 체크 → 작업 리포트. 시공 일정·메모 수정 가능. 관리자도 출동하므로 관리자 화면에도 같은 탭이 있음 */
export default function Work({ onStart }: { onStart: (r: Request) => void }) {
  const me = useMe();
  const admin = me.role === 'admin';
  const mine = useMyWork();
  const techs = useTechs();   // 캘린더 일정 변경 때 정·부 연락처
  const { requests, reload, loading } = useRequests();
  const { toast, confirm } = useUi();
  const t = useListTools(mine, { withAssignee: true, defaultSort: 'wish_asc' });   // 검색 · 단지만 씀(정렬은 날짜 격자가 대신함)
  const [open, setOpen] = useState<string | null>(null);   // 세부 카드가 열린 건
  const [offset, setOffset] = useState(0);   // 달 넘기기 (0 = 이번 달)
  const [holidays, setHolidays] = useState<Record<string, string>>({});
  useEffect(() => { api.listHolidays().then(setHolidays).catch(() => setHolidays({})); }, []);
  const [chk, setChk] = useState<{ r: Request; kind: ChecklistKind } | null>(null);
  const [editing, setEditing] = useState<Request | null>(null);   // 시공 일정 수정 중인 건
  const [busy, setBusy] = useState(false);
  const todayCount = mine.filter(r => r.wish.startsWith(today())).length;
  // 42차: 날짜 박스를 누르면 그 날을 내 휴가로 등록·취소(하루 단위). 여러 날은 "내 정보 → 내 휴가" 에서 기간으로
  const vac = useVacations();
  useEffect(() => { vac.reload(); }, [requests]);   // eslint-disable-line react-hooks/exhaustive-deps — 새로고침·변경 때 휴가도 다시 읽음
  const myVac = (d: string) => vac.list.find(v => v.tech_id === me.id && v.start_day <= d && d <= v.end_day);
  const [vacBusy, setVacBusy] = useState(false);
  async function toggleVacation(d: string) {
    if (vacBusy) return;
    const cur = myVac(d);
    if (cur) {
      const range = cur.start_day !== cur.end_day;
      if (!await confirm(`${mdw(d)} 휴가를 취소할까요?` + (range ? `\n등록된 휴가 ${fmtRange(cur)} 에서 이 날만 빠집니다.` : ''), '휴가 취소')) return;
      setVacBusy(true);
      try {
        // 기간 휴가의 하루만 취소 → 앞·뒤 남은 기간을 먼저 새로 넣고 원래 휴가를 지움(중간에 실패해도 휴가가 줄어들지는 않게)
        if (range && cur.start_day < d) await api.addVacation({ tech_id: me.id, start_day: cur.start_day, end_day: addDays(d, -1), note: cur.note });
        if (range && d < cur.end_day) await api.addVacation({ tech_id: me.id, start_day: addDays(d, 1), end_day: cur.end_day, note: cur.note });
        await api.removeVacation(cur.id); await vac.reload(); toast(`${mdw(d)} 휴가를 취소했습니다`);
      } catch (e) { await vac.reload(); toast('실패: ' + (e as Error).message); }
      finally { setVacBusy(false); }
      return;
    }
    const jobs = mine.filter(r => r.wish.slice(0, 10) === d);
    const short = crewShort(techs.map(x => x.id), d, [...vac.list, { id: 'new', tech_id: me.id, start_day: d, end_day: d, note: '', created_at: '' }]);
    if (!await confirm(`${mdw(d)} 하루를 내 휴가로 등록할까요?`
      + (jobs.length ? `\n이 날 내게 지정된 일정이 ${jobs.length}건 있습니다 — 일정은 그대로 남으니 관리자에게 알려 주세요.` : '')
      + (short ? '\n이 날은 출동 가능한 기사가 2명 미만이 되어 신청 페이지 접수가 막힙니다(이미 잡힌 신청은 그대로).' : ''), '휴가 등록')) return;
    setVacBusy(true);
    try { await api.addVacation({ tech_id: me.id, start_day: d, end_day: d, note: '' }); await vac.reload(); toast(`${mdw(d)} 휴가를 등록했습니다${short ? ' · 이 날 전체 단지 접수 불가' : ''}`); }
    catch (e) { toast('실패: ' + (e as Error).message); }
    finally { setVacBusy(false); }
  }

  /** 못 가게 된 건을 관리자에게 되돌림 — 신규로 바뀌고 담당 해제(관리자 신청 목록에서 다시 지정) */
  async function hold(r: Request) {
    if (!await confirm(admin ? `${r.addr} 건의 배정을 취소하고 신청 목록(신규)으로 되돌릴까요?` : `${r.addr} 건을 관리자에게 되돌릴까요? 담당이 해제되고 관리자가 다시 기사를 지정합니다.`, '되돌리기')) return;
    try { await api.setRequestStatus(r.id, '신규'); await reload(); toast(admin ? '신청 목록으로 되돌렸습니다' : '관리자에게 되돌렸습니다 — 내 일정에서 빠집니다'); setOpen(null); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  /** 체크리스트 모두 확인 → 기록 저장 후 다음 단계 */
  async function done(items: string[]) {
    if (!chk) return;
    const { r, kind } = chk; setBusy(true);
    try {
      await api.saveChecklist(r.id, kind, { done_at: new Date().toISOString(), by: me.name, items });
      // 28차: 팀(정·부)은 지정된 대로 유지 — 부 기사가 눌러도 정이 바뀌지 않음
      if (kind === 'pre') { await api.setRequestStatus(r.id, '출동중'); await reload(); toast('출동 중으로 바뀌었습니다'); setChk(null); }
      else { await reload(); setChk(null); onStart({ ...r, checklist: { ...(r.checklist ?? {}), post: { done_at: '', by: me.name, items } } }); }
    } catch (e) { toast('실패: ' + (e as Error).message); }
    finally { setBusy(false); }
  }
  /** 시공 일정·메모 변경 → DB · (일정이 바뀌면) 캘린더 기존 일정 삭제 후 재생성 */
  async function saveSchedule(r: Request, wish: string, extras: string) {
    setBusy(true);
    try {
      await api.updateRequest(r.id, { wish, extras }); await reload();
      if (wish !== r.wish) { const tm = teamOf(r, techs); addDispatchEvent({ ...r, wish, extras }, tm.lead ? { lead: tm.lead, sub: tm.sub } : soloTeam(me), true); }
      toast(wish !== r.wish ? '시공 일정을 바꿨습니다 — 캘린더 일정도 옮겨집니다' : '메모를 저장했습니다'); setEditing(null);
    } catch (e) { toast('실패: ' + (e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <section className="mywork">
      <MonthNav className="top" offset={offset} setOffset={o => { setOffset(o); setOpen(null); setEditing(null); }} />
      <ListToolbar t={t} noSort placeholder="검색: 동·호수, 연락처, 평형" />
      <div className="reqsum">
        <span className="note" style={{ margin: 0 }}>{t.filtered ? `${t.all.length}건 표시`
          : !mine.length ? (loading ? '불러오는 중…' : admin ? '내게 지정된 일정이 없습니다 — 신청 목록에서 "내가 접수" 를 누르면 여기에 표시됩니다' : '지정된 일정이 없습니다 — 관리자가 기사를 지정하면 여기에 표시됩니다')
          : <>내 일정 <b>{mine.length}</b>건 · 오늘 {todayCount}건</>}</span>
        <span style={{ flex: 1 }} />
        <button className="btn sm ghost" onClick={async () => { await reload(); toast('일정을 새로 불러왔습니다'); }}>새로고침</button>
      </div>
      <p className="note vachint">날짜 박스를 누르면 그 날을 <b>내 휴가</b>로 등록하거나 취소합니다. 여러 날은 "내 정보 → 내 휴가" 에서 기간으로 넣을 수 있습니다.</p>
      {/* 신청 목록과 같은 격자 — 내게 지정된 건이 있는 칸을 누르면 그 날 아래 세부 카드. 빈 평일도 표시(주말·공휴일 제외) */}
      <DayGrid items={t.all} open={open} offset={offset} holidays={holidays} nav={false}
        onDateClick={toggleVacation} dateMark={d => myVac(d) ? '휴가' : null}
        dateAria={(d, label) => `${label} ${myVac(d) ? '내 휴가 취소 — 현재 휴가' : '내 휴가로 등록'}`} dateTitle="누르면 이 날을 내 휴가로 등록·취소"
        setOffset={o => { setOffset(o); setOpen(null); setEditing(null); }}
        onToggle={id => { setOpen(open === id ? null : id); setEditing(null); }}
        detail={(r, info) => <>
          {info.clashWith && <div className="warn dclash">⚠ 같은 시간대에 다른 일정이 있습니다: <b>{info.clashWith.addr}</b> — {admin ? '신청 목록에서 일정을 조정하세요' : '관리자에게 확인하세요'}</div>}
          <RequestCard r={r} showAssignee actions={<>
            {r.status === '접수완료' && <button className="btn sm full" onClick={() => setChk({ r, kind: 'pre' })}>출동 · 작업 전 체크</button>}
            {r.status === '출동중' && (r.checklist?.post
              ? <button className="btn sm full" onClick={() => onStart(r)}>작업 리포트 작성</button>
              : <button className="btn sm full" onClick={() => setChk({ r, kind: 'post' })}>완료 · 작업 후 체크</button>)}
            <button className="btn sm ghost" onClick={() => setEditing(editing?.id === r.id ? null : r)}>{editing?.id === r.id ? '수정 취소' : '일정 · 메모 수정'}</button>
            <MapLink addr={r.addr} />
            <button className="btn sm ghost" onClick={() => hold(r)}>{admin ? '배정 취소 · 신청 목록으로' : '보류 · 관리자에게 되돌리기'}</button>
          </>} />
          {editing?.id === r.id && <ScheduleEditor r={r} busy={busy} onSave={(w, x) => saveSchedule(r, w, x)} onCancel={() => setEditing(null)} />}
        </>} />
      {chk && <Checklist kind={chk.kind} addr={chk.r.addr} busy={busy} onDone={done} onCancel={() => !busy && setChk(null)} />}
    </section>
  );
}

/** 시공 일정·메모 수정 — 고객과 통화 후 날짜·시간대를 바꾸고, 통화 내용·현장 메모를 남김(항목의 "메모: …" 로 저장돼 카드·시트에 보임) */
function ScheduleEditor({ r, busy, onSave, onCancel }: { r: Request; busy: boolean; onSave: (wish: string, extras: string) => void; onCancel: () => void }) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:\s+(.+))?$/.exec(r.wish.trim());
  const cur = splitMemo(r.extras);
  const [date, setDate] = useState(m?.[1] ?? today());
  const [time, setTime] = useState(m?.[2] ?? '');
  const [memo, setMemo] = useState(cur.memo);
  const wish = date ? (time ? `${date} ${time}` : date) : '';
  const extras = withMemo(r.extras, memo);
  const changed = wish !== r.wish || extras !== r.extras;
  return (
    <div className="sizes-editor schedit">
      <div className="note" style={{ marginTop: 0, marginBottom: 8 }}>고객과 협의한 시공 일정으로 바꾸고, 통화 내용이나 현장 메모를 남깁니다. 일정이 바뀌면 캘린더 일정도 함께 옮겨집니다.</div>
      <div className="two">
        <div><label>시공 날짜</label><input type="date" value={date} onChange={e => setDate(e.target.value)} aria-label="시공 날짜" /></div>
        <div><label>시간대</label>
          <select value={time} onChange={e => setTime(e.target.value)} aria-label="시공 시간대">
            <option value="">시간 미정</option>{TIMES.map(x => <option key={x} value={x}>{x}</option>)}{time && !TIMES.includes(time) && <option value={time}>{time}</option>}
          </select></div>
      </div>
      <div style={{ marginTop: 8 }}><label>메모 <span style={{ fontWeight: 400 }}>(고객 요청·통화 내용·현장 특이사항, 300자)</span></label>
        <textarea value={memo} onChange={e => setMemo(e.target.value)} rows={3} maxLength={300} placeholder="예: 고객 요청으로 오후로 변경, 방문 전 전화" aria-label="메모" /></div>
      <div className="row" style={{ marginTop: 10 }}>
        <button type="button" className="btn sm ghost" onClick={onCancel} disabled={busy}>취소</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn sm" onClick={() => wish ? onSave(wish, extras) : undefined} disabled={busy || !date || !changed}>{busy ? '저장 중…' : '저장'}</button>
      </div>
    </div>
  );
}
