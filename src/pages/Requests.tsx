import { useState, type FormEvent } from 'react';
import { api } from '../api';
import RequestCard, { MapLink } from '../components/RequestCard';
import RequestFields, { EMPTY_FIELDS, maskPhone, parseRequest, toInput, useSlotStatus, validateFields, type ReqFields } from '../components/RequestFields';
import { useMe } from '../lib/auth';
import { addDispatchEvent, googleEnabled, syncRequests, toRow, updateReport } from '../lib/google';
import { num } from '../lib/format';
import { useRequests } from '../lib/data';
import type { RecordData, ReqStatus, Request } from '../lib/types';
import { useUi } from '../lib/ui';

const ORDER: { [k in ReqStatus]: number } = { 신규: 0, 출동중: 1, 완료: 2 };

/** 정렬 기준 — 신청일·희망일·완료일 (완료일이 없는 건은 뒤로) */
type SortKey = 'sub_desc' | 'sub_asc' | 'wish_asc' | 'wish_desc' | 'done_desc' | 'done_asc';
const SORTS: { k: SortKey; label: string }[] = [
  { k: 'sub_desc', label: '신청일 최신순' }, { k: 'sub_asc', label: '신청일 오래된순' },
  { k: 'wish_asc', label: '희망일 빠른순' }, { k: 'wish_desc', label: '희망일 늦은순' },
  { k: 'done_desc', label: '완료일 최신순' }, { k: 'done_asc', label: '완료일 오래된순' },
];
const aptOf = (addr: string) => { const m = /^(.*?)\s*\d+\s*동/.exec(addr); return m ? m[1].trim() : ''; };
const cmpStr = (a: string, b: string) => a.localeCompare(b);
function sortBy(list: Request[], k: SortKey): Request[] {
  const L = [...list];
  const nz = (v: string | null | undefined) => v ?? '';
  switch (k) {
    case 'sub_asc': return L.sort((a, b) => cmpStr(a.submitted_at, b.submitted_at));
    case 'wish_asc': return L.sort((a, b) => (!a.wish === !b.wish ? cmpStr(a.wish, b.wish) : a.wish ? -1 : 1));
    case 'wish_desc': return L.sort((a, b) => (!a.wish === !b.wish ? cmpStr(b.wish, a.wish) : a.wish ? -1 : 1));
    case 'done_desc': return L.sort((a, b) => (!a.completed_at === !b.completed_at ? cmpStr(nz(b.completed_at), nz(a.completed_at)) : a.completed_at ? -1 : 1));
    case 'done_asc': return L.sort((a, b) => (!a.completed_at === !b.completed_at ? cmpStr(nz(a.completed_at), nz(b.completed_at)) : a.completed_at ? -1 : 1));
    default: return L.sort((a, b) => cmpStr(b.submitted_at, a.submitted_at));
  }
}

export default function Requests() {
  const me = useMe();
  const admin = me.role === 'admin';
  const { requests, loading, error, reload } = useRequests();
  const { toast, confirm } = useUi();
  const [editing, setEditing] = useState<Request | 'new' | null>(null);
  const [editingRec, setEditingRec] = useState<Request | null>(null);   // 완료 기록 수정
  const [filter, setFilter] = useState<'진행' | ReqStatus>('진행');   // 관리자용 상태 필터. 기본 = 신규+출동중
  const [q, setQ] = useState('');            // 검색어 (주소·연락처·항목·담당 기사)
  const [apt, setApt] = useState('');        // 단지 필터
  const [sort, setSort] = useState<SortKey>('sub_desc');

  const apts = Array.from(new Set(requests.map(r => aptOf(r.addr)).filter(Boolean))).sort();
  // 완료일 정렬은 관리자 '완료' 탭에서만. 다른 탭으로 옮기면 신청일 최신순으로
  const sortOptions = SORTS.filter(o => (admin && filter === '완료') || !o.k.startsWith('done'));
  const changeFilter = (k: typeof filter) => { setFilter(k); if (k !== '완료' && sort.startsWith('done')) setSort('sub_desc'); };
  let L = [...requests];
  if (admin) L = L.filter(r => filter === '진행' ? r.status !== '완료' : r.status === filter);
  else L = L.filter(r => r.status === '신규');   // 기사: 출동중 건은 '진행 중' 탭에서, 완료 건은 관리자만
  if (apt) L = L.filter(r => aptOf(r.addr) === apt);
  const qq = q.trim().toLowerCase(), qd = qq.replace(/\D/g, '');
  if (qq) L = L.filter(r => [r.addr, r.phone, r.extras, r.assignee_name ?? '', r.wish].join(' ').toLowerCase().includes(qq) || (qd.length >= 3 && r.phone.replace(/\D/g, '').includes(qd)));
  L = sortBy(L, sort);
  if (sort === 'sub_desc' && filter === '진행') L.sort((a, b) => ORDER[a.status] - ORDER[b.status]);   // 기본 보기는 신규를 위로 (안정 정렬)
  const count = (st: ReqStatus) => requests.filter(r => r.status === st).length;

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
          {([['진행', '진행 중'], ['신규', '신규'], ['출동중', '출동중'], ['완료', '완료']] as const).map(([k, label]) => (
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
      {editingRec && <RecordEditForm r={editingRec} onClose={() => setEditingRec(null)} onSaved={async () => { setEditingRec(null); await reload(); syncOne(editingRec.id); }} />}
      {error && <div className="warn">신청 목록을 불러오지 못했습니다: {error}</div>}
      <div className="cardgrid">
        {loading && !requests.length && <div className="loading">불러오는 중…</div>}
        {!loading && !L.length && (q || apt) && <div className="empty"><b>조건에 맞는 신청이 없습니다</b>검색어나 단지를 바꿔 보세요.</div>}
        {!loading && !L.length && !(q || apt) && (admin
          ? <div className="empty"><b>{filter === '완료' ? '완료된 신청이 없습니다' : '표시할 신청이 없습니다'}</b>{filter === '완료' ? '기사가 시공 결과를 저장하면 여기에 리포트 링크와 함께 표시됩니다.' : '구글 폼 웹훅이 연결되어 있으면 제출 즉시 여기에 표시됩니다.'}</div>
          : <div className="empty"><b>새 신청이 없습니다</b>새로고침을 눌러 다시 확인하세요.</div>)}
        {L.map(r => (
          <RequestCard key={r.id} r={r} showAssignee={admin} actions={admin ? <>
            {r.report_url && <a className="btn sm" style={{ textAlign: 'center', textDecoration: 'none' }} href={r.report_url} target="_blank" rel="noreferrer">리포트</a>}
            <MapLink addr={r.addr} />
            {r.status === '신규' && <button className="btn sm ghost" onClick={() => setEditing(r)}>수정</button>}
            {r.status === '완료' && <button className="btn sm ghost" onClick={() => setEditingRec(r)}>기록 수정</button>}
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
          <div><label>상태</label><select value={status} onChange={e => setStatus(e.target.value as ReqStatus)}><option>신규</option><option>출동중</option><option>완료</option></select></div>
          <div><label>담당 기사 (선택)</label><input value={assignee} onChange={e => setAssignee(e.target.value)} placeholder="이름" /></div>
        </div>
      )}
      <div className="row"><button className="btn sm" type="submit" disabled={busy}>저장</button><button className="btn sm ghost" type="button" onClick={onClose}>취소</button></div>
    </form>
  );
}

/* ---- 관리자: 시공 완료 기록 수정 — 결과값만 고침. 저장하면 구글 시공 기록 시트 행 갱신 + PDF 재생성(기존 사진 사용) ---- */
const MATERIALS = ['', '아연도강관', '동관', 'PB관', '모름'];
function RecordEditForm({ r, onClose, onSaved }: { r: Request; onClose: () => void; onSaved: () => void }) {
  const { toast } = useUi();
  const base: RecordData = r.record ?? {
    work_date: r.updated_at.slice(0, 10), completion_year: null, pipe_material: '', worker_name: r.assignee_name ?? '', worker_phone: '',
    client_phone: r.phone, s_dirty: null, s_clean: null, h_dirty: null, h_clean: null, memo: '', pdf_url: null,
  };
  const str = (v: number | null) => v === null || v === undefined ? '' : String(v);
  const [f, setF] = useState({
    work_date: base.work_date, completion_year: str(base.completion_year), pipe_material: base.pipe_material,
    worker_name: base.worker_name, worker_phone: base.worker_phone,
    s_dirty: str(base.s_dirty), s_clean: str(base.s_clean), h_dirty: str(base.h_dirty), h_clean: str(base.h_clean), memo: base.memo,
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const s = num(f.s_dirty) !== null && num(f.s_clean) !== null, h = num(f.h_dirty) !== null && num(f.h_clean) !== null;
    if (!s && !h) return toast('수도·난방 중 최소 한 계통의 탁도(녹물·세정 후)를 입력하세요');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.work_date)) return toast('시공일을 확인하세요');
    const rec: RecordData = {
      work_date: f.work_date, completion_year: num(f.completion_year) === null ? null : Math.round(num(f.completion_year)!), pipe_material: f.pipe_material,
      worker_name: f.worker_name.trim(), worker_phone: f.worker_phone.trim(), client_phone: base.client_phone || r.phone,
      s_dirty: s ? num(f.s_dirty) : null, s_clean: s ? num(f.s_clean) : null, h_dirty: h ? num(f.h_dirty) : null, h_clean: h ? num(f.h_clean) : null,
      memo: f.memo.trim(), pdf_url: base.pdf_url,
    };
    setBusy(true);
    try {
      // 1) 구글: 시공 기록 시트 행 갱신 + PDF 재생성 (실패하면 앱에도 저장하지 않음)
      const res = await updateReport(r, rec);
      rec.pdf_url = res.pdfUrl;
      // 2) 앱 DB 에 결과값 저장
      await api.updateRecord(r.id, rec);
      toast('기록을 수정했습니다 — 시트와 PDF 가 다시 만들어졌습니다'); onSaved();
    } catch (ex) { toast('수정 실패: ' + (ex as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <form className="card narrow" onSubmit={submit} noValidate>
      <h3 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--deep)' }}>시공 완료 기록 수정</h3>
      <p className="note" style={{ margin: '0 0 12px' }}>{r.addr} · {r.phone}{!r.record && ' — 이 건은 결과값이 앱에 없어 빈 칸으로 시작합니다. 시트·PDF 값을 보고 다시 입력하세요'}</p>
      <div className="two" style={{ marginBottom: 14 }}>
        <div><label>시공일</label><input type="date" value={f.work_date} onChange={set('work_date')} /></div>
        <div><label>준공연도</label><input inputMode="numeric" value={f.completion_year} onChange={set('completion_year')} placeholder="예: 2004" /></div>
      </div>
      <div className="two" style={{ marginBottom: 14 }}>
        <div><label>배관 재질</label><select value={f.pipe_material} onChange={set('pipe_material')}>{MATERIALS.map(m => <option key={m} value={m}>{m || '선택'}</option>)}</select></div>
        <div><label>시공기사</label><input value={f.worker_name} onChange={set('worker_name')} /></div>
      </div>
      <div className="field"><label>기사 연락처</label><input inputMode="numeric" value={f.worker_phone} onChange={e => setF({ ...f, worker_phone: maskPhone(e.target.value) })} placeholder="010-0000-0000" maxLength={13} /></div>
      <div className="field"><label>수도배관 (급수) — 청소 중 녹물 / 세정 후 NTU</label>
        <div className="two"><input inputMode="decimal" value={f.s_dirty} onChange={set('s_dirty')} placeholder="녹물" /><input inputMode="decimal" value={f.s_clean} onChange={set('s_clean')} placeholder="세정 후" /></div>
        <p className="note">둘 다 비우면 수도배관은 시공 안 한 것으로 저장됩니다</p></div>
      <div className="field"><label>난방배관 — 청소 중 녹물 / 세정 후 NTU</label>
        <div className="two"><input inputMode="decimal" value={f.h_dirty} onChange={set('h_dirty')} placeholder="녹물" /><input inputMode="decimal" value={f.h_clean} onChange={set('h_clean')} placeholder="세정 후" /></div></div>
      <div className="field"><label>비고</label><input value={f.memo} onChange={set('memo')} /></div>
      <p className="note" style={{ marginBottom: 10 }}>저장하면 구글 시공 기록 시트의 이 건 행이 바뀌고, 드라이브 폴더의 기존 사진으로 결과 리포트 PDF 를 다시 만듭니다(옛 PDF 는 휴지통). 사진은 바꿀 수 없습니다.</p>
      <div className="row"><button className="btn sm" type="submit" disabled={busy}>{busy ? '저장 중…' : '저장'}</button><button className="btn sm ghost" type="button" onClick={onClose}>취소</button></div>
    </form>
  );
}
