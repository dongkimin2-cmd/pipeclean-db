import { useState, type FormEvent } from 'react';
import { api } from '../api';
import RequestCard, { MapLink } from '../components/RequestCard';
import RequestFields, { EMPTY_FIELDS, parseRequest, toInput, useSlotStatus, validateFields, type ReqFields } from '../components/RequestFields';
import { useMe } from '../lib/auth';
import { addDispatchEvent, googleEnabled, syncRequests, toRow } from '../lib/google';
import { useRequests } from '../lib/data';
import type { ReqStatus, Request } from '../lib/types';
import { useUi } from '../lib/ui';

const ORDER: { [k in ReqStatus]: number } = { 신규: 0, 출동중: 1, 완료: 2 };

/** 정렬 기준 — 신청일·희망일 */
type SortKey = 'sub_desc' | 'sub_asc' | 'wish_asc' | 'wish_desc';
const SORTS: { k: SortKey; label: string }[] = [
  { k: 'sub_desc', label: '신청일 최신순' }, { k: 'sub_asc', label: '신청일 오래된순' },
  { k: 'wish_asc', label: '희망일 빠른순' }, { k: 'wish_desc', label: '희망일 늦은순' },
];
const aptOf = (addr: string) => { const m = /^(.*?)\s*\d+\s*동/.exec(addr); return m ? m[1].trim() : ''; };
const cmpStr = (a: string, b: string) => a.localeCompare(b);
function sortBy(list: Request[], k: SortKey): Request[] {
  const L = [...list];
  switch (k) {
    case 'sub_asc': return L.sort((a, b) => cmpStr(a.submitted_at, b.submitted_at));
    case 'wish_asc': return L.sort((a, b) => (!a.wish === !b.wish ? cmpStr(a.wish, b.wish) : a.wish ? -1 : 1));
    case 'wish_desc': return L.sort((a, b) => (!a.wish === !b.wish ? cmpStr(b.wish, a.wish) : a.wish ? -1 : 1));
    default: return L.sort((a, b) => cmpStr(b.submitted_at, a.submitted_at));
  }
}

export default function Requests() {
  const me = useMe();
  const admin = me.role === 'admin';
  const { requests, loading, error, reload } = useRequests();
  const { toast, confirm } = useUi();
  const [editing, setEditing] = useState<Request | 'new' | null>(null);
  const [filter, setFilter] = useState<'진행' | '신규' | '출동중'>('진행');   // 관리자용 상태 필터. 기본 = 신규+출동중. 완료 건은 앱에 표시하지 않음(구글 워크스페이스에서 관리)
  const [q, setQ] = useState('');            // 검색어 (주소·연락처·항목·담당 기사)
  const [apt, setApt] = useState('');        // 단지 필터
  const [sort, setSort] = useState<SortKey>('sub_desc');

  const apts = Array.from(new Set(requests.map(r => aptOf(r.addr)).filter(Boolean))).sort();
  const sortOptions = SORTS;
  const changeFilter = (k: typeof filter) => setFilter(k);
  let L = requests.filter(r => r.status !== '완료');   // 완료 건은 앱에서 안 보임 — 리포트·기록은 구글 시트·드라이브에서
  if (admin) L = L.filter(r => filter === '진행' || r.status === filter);
  else L = L.filter(r => r.status === '신규');   // 기사: 출동중 건은 '진행 중' 탭에서, 완료 건은 관리자만
  if (apt) L = L.filter(r => aptOf(r.addr) === apt);
  const qq = q.trim().toLowerCase(), qd = qq.replace(/\D/g, '');
  if (qq) L = L.filter(r => [r.addr, r.phone, r.extras, r.assignee_name ?? '', r.wish].join(' ').toLowerCase().includes(qq) || (qd.length >= 3 && r.phone.replace(/\D/g, '').includes(qd)));
  L = sortBy(L, sort);
  if (sort === 'sub_desc' && filter === '진행') L.sort((a, b) => ORDER[a.status] - ORDER[b.status]);   // 기본 보기는 신규를 위로 (안정 정렬)
  const count = (st: '신규' | '출동중') => requests.filter(r => r.status === st).length;

  async function dispatch(r: Request) {
    try {
      await api.setRequestStatus(r.id, '출동중', { id: me.id, name: me.name }); await reload();
      addDispatchEvent(r, me);   // 관리자 캘린더 일정 + 내 구글 캘린더 초대 (설정된 경우, 실패해도 무시) — 신청 목록 시트 상태도 스크립트가 갱신
      toast(googleEnabled ? "'진행 중' 탭에 추가 · 캘린더에 일정이 초대됩니다" : "'진행 중' 탭에 추가되었습니다");
    }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  async function del(r: Request) {
    if (!await confirm(`${r.addr} 신청을 삭제할까요?`)) return;
    try { await api.deleteRequest(r.id); await reload(); toast('삭제되었습니다'); void syncRequests([toRow(r, true)]); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  /** 저장·수정 뒤 최신 행을 구글 '신청 목록' 시트에 반영 (실패해도 무시) */
  async function syncOne(id: string) {
    try { const r = (await api.listRequests()).find(x => x.id === id); if (r) void syncRequests([toRow(r)]); } catch { /* 무시 */ }
  }

  return (
    <section>
      {admin && (
        <div className="filters">
          {([['진행', '진행 중'], ['신규', '신규'], ['출동중', '출동중']] as const).map(([k, label]) => (
            <button key={k} className={filter === k ? 'on' : ''} onClick={() => changeFilter(k)}>
              {label}{k === '진행' ? '' : <span className="n">{count(k)}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="toolbar">
        <input className="search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="검색: 동·호수, 연락처, 평형, 기사" aria-label="검색" />
        <select value={apt} onChange={e => setApt(e.target.value)} aria-label="단지"><option value="">전체 단지</option>{apts.map(a => <option key={a} value={a}>{a}</option>)}</select>
        <select value={sort} onChange={e => setSort(e.target.value as SortKey)} aria-label="정렬">{sortOptions.map(o => <option key={o.k} value={o.k}>{o.label}</option>)}</select>
      </div>
      <div className="reqsum">
        <span className="note" style={{ margin: 0 }}>{(q || apt) ? `${L.length}건 표시` : ''}</span>
        <span style={{ flex: 1 }} />
        <button className="btn sm ghost" onClick={async () => { await reload(); toast(`신청 ${requests.length}건`); }}>새로고침</button>
        {admin && <button className="btn sm" onClick={() => setEditing(editing === 'new' ? null : 'new')}>＋ 신청 추가</button>}
      </div>
      {editing && <RequestForm target={editing} onClose={() => setEditing(null)} onSaved={async (id) => { setEditing(null); await reload(); syncOne(id); }} />}
      {error && <div className="warn">신청 목록을 불러오지 못했습니다: {error}</div>}
      <div className="cardgrid">
        {loading && !requests.length && <div className="loading">불러오는 중…</div>}
        {!loading && !L.length && (q || apt) && <div className="empty"><b>조건에 맞는 신청이 없습니다</b>검색어나 단지를 바꿔 보세요.</div>}
        {!loading && !L.length && !(q || apt) && (admin
          ? <div className="empty"><b>표시할 신청이 없습니다</b>신청 페이지·구글 폼으로 접수되면 여기에 표시됩니다. 완료된 건은 구글 시트·드라이브에서 확인하세요.</div>
          : <div className="empty"><b>새 신청이 없습니다</b>새로고침을 눌러 다시 확인하세요.</div>)}
        {L.map(r => (
          <RequestCard key={r.id} r={r} showAssignee={admin} actions={admin ? <>
            <MapLink addr={r.addr} />
            {r.status === '신규' && <button className="btn sm ghost" onClick={() => setEditing(r)}>수정</button>}
            <button className="btn sm danger" onClick={() => del(r)}>삭제</button>
          </> : <>
            {r.status === '신규' && <button className="btn sm" onClick={() => dispatch(r)}>출동 시작</button>}
            <MapLink addr={r.addr} />
          </>} />
        ))}
      </div>
    </section>
  );
}

/* ---- 관리자: 신청 추가/수정 폼 — 고객 신청 페이지와 같은 입력 칸(components/RequestFields) + 상태·담당·메모 ---- */
function RequestForm({ target, onClose, onSaved }: { target: Request | 'new'; onClose: () => void; onSaved: (id: string) => void }) {
  const isNew = target === 'new';
  const r = isNew ? null : target;
  const { toast } = useUi();
  const [f, setF] = useState<ReqFields>(r ? parseRequest(r) : EMPTY_FIELDS);
  const [memo, setMemo] = useState(() => { const m = /메모:\s*([^·]+)/.exec(r?.extras ?? ''); return m ? m[1].trim() : ''; });
  const [status, setStatus] = useState<ReqStatus>(r?.status ?? '신규');
  const [assignee, setAssignee] = useState(r?.assignee_name ?? '');
  const [busy, setBusy] = useState(false);
  const slot = useSlotStatus(f.date);
  // 옛 형식(단지명+동·호수로 안 읽히는 주소)은 되돌려 읽지 못하므로 안내
  const legacy = !!r && (!f.dong || !f.ho) && !!r.addr;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const v = validateFields(f); if (v) return toast(v);
    setBusy(true);
    try {
      const input = toInput(f, { memo, keepExtras: r?.extras });
      let id = r?.id ?? '';
      if (isNew) id = (await api.createRequest(input)).id;
      else await api.updateRequest(r!.id, { ...input, status, assignee_name: assignee.trim() || null, ...(status === '신규' ? { assignee_id: null, assignee_name: null } : {}) });
      toast(isNew ? '신청이 추가되었습니다' : '수정되었습니다'); onSaved(id);
    } catch (ex) { toast('실패: ' + (ex as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <form className="card narrow" onSubmit={submit} noValidate>
      <h3 style={{ margin: '0 0 10px', fontSize: 15, color: 'var(--deep)' }}>{isNew ? '신청 수동 추가' : '신청 수정'}</h3>
      {legacy && <div className="warn">기존 주소 "{r!.addr}" 는 동·호수 형식으로 읽지 못했습니다. 아래에 다시 입력하면 새 형식으로 저장됩니다.</div>}
      <RequestFields f={f} setF={setF} status={slot.status} statusBusy={slot.busy} enforce={false} autoFocus={isNew} />
      <div className="field"><label>메모 (선택)</label><input value={memo} onChange={e => setMemo(e.target.value)} /></div>
      {!isNew && (
        <div className="two" style={{ marginBottom: 14 }}>
          <div><label>상태</label><select value={status} onChange={e => setStatus(e.target.value as ReqStatus)}><option>신규</option><option>출동중</option></select></div>
          <div><label>담당 기사 (선택)</label><input value={assignee} onChange={e => setAssignee(e.target.value)} placeholder="이름" /></div>
        </div>
      )}
      <div className="row"><button className="btn sm" type="submit" disabled={busy}>저장</button><button className="btn sm ghost" type="button" onClick={onClose}>취소</button></div>
    </form>
  );
}
