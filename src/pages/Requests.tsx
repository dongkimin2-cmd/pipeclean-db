import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { DayGrid } from '../components/DayGrid';
import { MemoEditor } from '../components/JobList';
import { ListToolbar, useListTools } from '../components/ListTools';
import RequestCard, { MapLink } from '../components/RequestCard';
import RequestFields, { EMPTY_FIELDS, parseRequest, toInput, useSlotStatus, validateFields, type ReqFields } from '../components/RequestFields';
import { useMe } from '../lib/auth';
import { addDispatchEvent, googleEnabled, syncRequests, toRow } from '../lib/google';
import { useRequests } from '../lib/data';
import { fmtTs, fmtWish, today } from '../lib/format';
import type { ReqStatus, Request } from '../lib/types';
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
  const [closed, setClosed] = useState<Record<string, string>>({});   // 접수 중지일(v15) — 행은 남기고 "중지" 표시
  useEffect(() => { api.listHolidays().then(setHolidays).catch(() => setHolidays({})); }, []);
  const loadClosed = () => api.listClosedDays().then(l => setClosed(Object.fromEntries(l.map(c => [c.day, c.reason])))).catch(() => setClosed({}));
  useEffect(() => { loadClosed(); }, [requests]);   // 새로고침·변경 때 같이 다시 읽음
  /** 23차: 격자 날짜 박스 클릭 — 그 날 접수 중지 ↔ 재개 (사유는 설정 탭에서 적을 수 있음) */
  async function toggleClosed(d: string) {
    const label = fmtWish(d);
    if (d in closed) {
      if (!await confirm(`${label} 접수를 다시 받을까요?`, '다시 받기')) return;
      try { await api.removeClosedDay(d); toast(`${label} 접수를 다시 받습니다`); } catch (ex) { toast('실패: ' + (ex as Error).message); }
    } else {
      const n = requests.filter(r => r.status !== '완료' && r.wish.startsWith(d)).length;
      if (!await confirm(`${label} 접수를 중지할까요?${n ? ` 이미 잡힌 신청 ${n}건은 그대로 두고 새 접수만 막습니다.` : ''} 신청 페이지에서 이 날은 회색으로 표시됩니다.`, '중지')) return;
      try { await api.addClosedDay(d, ''); toast(`${label} 접수를 중지했습니다 — 사유는 설정 탭에서 적을 수 있습니다`); } catch (ex) { toast('실패: ' + (ex as Error).message); }
    }
    await loadClosed();
  }
  const [filter, setFilter] = useState<'진행' | '신규' | '접수완료' | '출동중'>('진행');   // 관리자용 상태 필터. 기본 = 신규+접수완료+출동중. 완료 건은 앱에 표시하지 않음(구글 워크스페이스에서 관리)
  const changeFilter = (k: typeof filter) => setFilter(k);
  let base = requests.filter(r => r.status !== '완료');   // 완료 건은 앱에서 안 보임 — 리포트·기록은 구글 시트·드라이브에서
  if (admin) base = base.filter(r => filter === '진행' || r.status === filter);
  else base = base.filter(r => r.status === '신규');   // 기사: 접수완료·출동중 건은 '진행 중' 탭에서
  // 검색 · 단지 · 정렬 · 페이지 (기사 화면 검색에는 담당 기사 제외)
  const t = useListTools(base, { withAssignee: admin, defaultSort: 'wish_asc' });   // 검색·단지만 씀(정렬은 날짜 격자가 대신함) — 페이지 대신 2주 단위 격자
  const L = t.all;
  const count = (st: '신규' | '접수완료' | '출동중') => requests.filter(r => r.status === st).length;
  const todayCount = requests.filter(r => r.status !== '완료' && r.wish.startsWith(today())).length;   // 오늘 방문 예정

  /** 접수: 신규 → 접수완료(담당 = 나). 출동은 '진행 중' 탭에서 작업 전 체크리스트를 마친 뒤 */
  async function accept(r: Request) {
    try {
      await api.setRequestStatus(r.id, '접수완료', { id: me.id, name: me.name }); await reload();
      addDispatchEvent(r, me);   // 관리자 캘린더 일정 + 내 구글 캘린더 초대 (설정된 경우, 실패해도 무시)
      void syncOne(r.id);        // 신청 목록 시트 상태 '접수완료'
      toast(googleEnabled ? (admin ? '접수완료 · 캘린더에 일정이 초대됩니다' : "'진행 중' 탭에 추가 · 캘린더에 일정이 초대됩니다") : (admin ? '접수완료로 바뀌었습니다' : "'진행 중' 탭에 추가되었습니다"));
    }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  async function del(r: Request) {
    if (!await confirm(`${r.addr} 신청을 삭제할까요?`)) return;
    try { await api.deleteRequest(r.id); await reload(); toast('삭제되었습니다'); void syncRequests([toRow(r, true)]); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  /** 기사 화면: 메모만 수정 → 항목의 "메모: …" 교체 + 시트 반영 (관리자는 '수정' 폼에 메모 칸이 있음) */
  async function saveMemo(r: Request, extras: string) {
    setMemoBusy(true);
    try { await api.updateRequest(r.id, { extras }); await reload(); toast('메모를 저장했습니다'); setMemoOf(null); void syncOne(r.id); }
    catch (e) { toast('실패: ' + (e as Error).message); }
    finally { setMemoBusy(false); }
  }
  /** 저장·수정 뒤 최신 행을 구글 '신청 목록' 시트에 반영 (실패해도 무시) */
  async function syncOne(id: string) {
    try { const r = (await api.listRequests()).find(x => x.id === id); if (r) void syncRequests([toRow(r)]); } catch { /* 무시 */ }
  }

  return (
    <section>
      {admin && (
        <div className="stat four statfilter" role="tablist" aria-label="상태 필터">
          {/* 요약 숫자 카드가 곧 필터 — 누르면 그 상태만 표시(전체 = 신규+접수완료+출동중). 오늘 방문 건수는 검색창 옆 안내로 */}
          {([['진행', '전체', count('신규') + count('접수완료') + count('출동중'), ''], ['신규', '신규', count('신규'), 'new'], ['접수완료', '접수완료', count('접수완료'), 'acc'], ['출동중', '출동 중', count('출동중'), 'go']] as const).map(([k, label, n, cls]) => (
            <button key={k} type="button" role="tab" aria-selected={filter === k} className={cls + (filter === k ? ' on' : '')} onClick={() => changeFilter(k)}>
              <b>{n}</b><small>{label}</small>
            </button>
          ))}
        </div>
      )}
      <ListToolbar t={t} noSort placeholder={admin ? '검색: 동·호수, 연락처, 평형, 기사' : '검색: 동·호수, 연락처, 평형'} />
      <div className="reqsum">
        <span className="note" style={{ margin: 0 }}>{t.filtered ? `${L.length}건 표시` : !loading && !L.length ? (admin ? '표시할 신청이 없습니다 — 신청 페이지·구글 폼으로 접수되면 여기에 표시됩니다' : '새 신청이 없습니다') : admin ? `오늘 방문 ${todayCount}건` : ''}</span>
        <span style={{ flex: 1 }} />
        <button className="btn sm ghost" onClick={async () => { await reload(); toast(`신청 ${requests.length}건`); }}>새로고침</button>
        {admin && <button className="btn sm" onClick={() => setEditing(editing && !('id' in editing) ? null : {})}>＋ 신청 추가</button>}
      </div>
      {editing && <RequestForm key={'id' in editing ? editing.id : 'new|' + (editing.date ?? '') + '|' + (editing.time ?? '')} target={editing} onClose={() => setEditing(null)} onSaved={async (id) => { setEditing(null); await reload(); syncOne(id); }} />}
      {error && <div className="warn">신청 목록을 불러오지 못했습니다: {error}</div>}
      {loading && !requests.length && <div className="loading">불러오는 중…</div>}
      {/* 날짜 행(월/일·요일) + 시간대 4칸 격자 — 시공이 있는 칸을 누르면 그 날 아래 세부 카드. 빈 평일도 표시(주말 제외), 2주 단위 ‹ › */}
      <DayGrid items={L} open={open} offset={offset} holidays={holidays} closed={closed}
        onDateClick={admin ? toggleClosed : undefined}
        onEmptyClick={admin ? (d, time) => { setEditing({ date: d, time }); setOpen(null); } : undefined}
        setOffset={o => { setOffset(o); setOpen(null); setMemoOf(null); }}
        onToggle={id => { setOpen(open === id ? null : id); setMemoOf(null); }}
        detail={(r, info) => <>
          {info.clashWith && <div className="warn dclash">⚠ 같은 시간대에 먼저 접수된 건이 있습니다: <b>{info.clashWith.addr}</b> (신청 {fmtTs(info.clashWith.submitted_at)}) — 고객과 협의해 {admin ? (r.status === '신규' ? '아래 "수정"에서 ' : "기사 '진행 중' 탭 일정 수정으로 ") : '관리자가 '}시공 일정을 조정하세요</div>}
          <RequestCard r={r} showAssignee={admin} actions={admin ? <>
            <MapLink addr={r.addr} />
            {r.status === '신규' && <button className="btn sm ghost" onClick={() => setEditing(r)}>수정</button>}
            <button className="btn sm danger" onClick={() => del(r)}>삭제</button>
          </> : <>
            {r.status === '신규' && <button className="btn sm full" onClick={() => accept(r)}>접수</button>}
            <button className="btn sm ghost" onClick={() => setMemoOf(memoOf === r.id ? null : r.id)}>{memoOf === r.id ? '메모 취소' : '메모 수정'}</button>
            <MapLink addr={r.addr} />
          </>} />
          {memoOf === r.id && <MemoEditor r={r} busy={memoBusy} onSave={x => saveMemo(r, x)} onCancel={() => setMemoOf(null)} />}
        </>} />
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
  const [f, setF] = useState<ReqFields>(r ? parseRequest(r) : { ...EMPTY_FIELDS, date: preset.date ?? '', time: preset.time ?? '' });
  const formRef = useRef<HTMLFormElement>(null);
  // 격자 칸에서 열린 폼은 화면 위쪽에 있으므로 폼으로 스크롤
  useEffect(() => { if (preset.date) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const [status, setStatus] = useState<ReqStatus>(r?.status ?? '신규');
  const [assignee, setAssignee] = useState(r?.assignee_name ?? '');
  const [busy, setBusy] = useState(false);
  const slot = useSlotStatus(f.date, f.apt);
  // 옛 형식(단지명+동·호수로 안 읽히는 주소)은 되돌려 읽지 못하므로 안내
  const legacy = !!r && (!f.dong || !f.ho) && !!r.addr;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const v = validateFields(f); if (v) return toast(v);
    setBusy(true);
    try {
      const input = toInput(f, { keepExtras: r?.extras });
      let id = r?.id ?? '';
      if (isNew) id = (await api.createRequest(input)).id;
      else await api.updateRequest(r!.id, { ...input, status, assignee_name: assignee.trim() || null, ...(status === '신규' ? { assignee_id: null, assignee_name: null } : {}) });
      toast(isNew ? '신청이 추가되었습니다' : '수정되었습니다'); onSaved(id);
    } catch (ex) { toast('실패: ' + (ex as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <form className="card narrow" onSubmit={submit} noValidate ref={formRef}>
      <h3>{isNew ? '신청 수동 추가' : '신청 수정'}{isNew && preset.date && <small className="preset"> — {fmtWish(preset.date)} {preset.time}</small>}</h3>
      {legacy && <div className="warn">기존 주소 "{r!.addr}" 는 동·호수 형식으로 읽지 못했습니다. 아래에 다시 입력하면 새 형식으로 저장됩니다.</div>}
      <RequestFields f={f} setF={setF} status={slot.status} statusBusy={slot.busy} enforce={false} autoFocus={isNew} />
      {!isNew && (
        <div className="two" style={{ marginBottom: 14 }}>
          <div><label>상태</label><select value={status} onChange={e => setStatus(e.target.value as ReqStatus)}><option>신규</option><option>접수완료</option><option>출동중</option></select></div>
          <div><label>담당 기사 (선택)</label><input value={assignee} onChange={e => setAssignee(e.target.value)} placeholder="이름" /></div>
        </div>
      )}
      <div className="row"><button className="btn sm" type="submit" disabled={busy}>저장</button><button className="btn sm ghost" type="button" onClick={onClose}>취소</button></div>
    </form>
  );
}
