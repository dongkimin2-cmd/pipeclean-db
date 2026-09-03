import { useState, type FormEvent } from 'react';
import { api } from '../api';
import RequestCard, { MapLink } from '../components/RequestCard';
import { useMe } from '../lib/auth';
import { useRequests } from '../lib/data';
import type { ReqStatus, Request } from '../lib/types';
import { useUi } from '../lib/ui';

const ORDER: { [k in ReqStatus]: number } = { 신규: 0, 출동중: 1, 완료: 2 };

export default function Requests() {
  const me = useMe();
  const admin = me.role === 'admin';
  const { requests, loading, error, reload } = useRequests();
  const { toast, confirm } = useUi();
  const [editing, setEditing] = useState<Request | 'new' | null>(null);
  const [showDone, setShowDone] = useState(false);       // 완료 건은 기본 숨김 (관리자만 펼쳐볼 수 있음)

  const doneCount = requests.filter(r => r.status === '완료').length;
  let L = [...requests].sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.submitted_at.localeCompare(a.submitted_at));
  if (!admin) L = L.filter(r => r.status !== '출동중');   // 기사: 출동중 건은 '진행 중' 탭에서
  if (!admin || !showDone) L = L.filter(r => r.status !== '완료');

  async function dispatch(r: Request) {
    try { await api.setRequestStatus(r.id, '출동중', { id: me.id, name: me.name }); await reload(); toast("'진행 중' 탭에 추가되었습니다"); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  async function setStatus(r: Request, st: ReqStatus) {
    try { await api.setRequestStatus(r.id, st); await reload(); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  async function del(r: Request) {
    if (!await confirm(`${r.name ? r.name + ' · ' : ''}${r.addr} 신청을 삭제할까요?`)) return;
    try { await api.deleteRequest(r.id); await reload(); toast('삭제되었습니다'); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }

  return (
    <section>
      <div className="reqsum">
        <span style={{ flex: 1 }} />
        {admin && doneCount > 0 && <button className="btn sm ghost" style={{ color: 'var(--muted)' }} onClick={() => setShowDone(!showDone)}>{showDone ? '완료 숨기기' : `완료 ${doneCount}건 보기`}</button>}
        <button className="btn sm ghost" onClick={async () => { await reload(); toast(`신청 ${requests.length}건`); }}>새로고침</button>
        {admin && <button className="btn sm" onClick={() => setEditing(editing === 'new' ? null : 'new')}>＋ 신청 추가</button>}
      </div>
      {editing && <RequestForm target={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload(); }} />}
      {error && <div className="warn">신청 목록을 불러오지 못했습니다: {error}</div>}
      <div className="cardgrid">
        {loading && !requests.length && <div className="loading">불러오는 중…</div>}
        {!loading && !L.length && (admin
          ? <div className="empty"><b>표시할 신청이 없습니다</b>구글 폼 웹훅이 연결되어 있으면 제출 즉시 여기에 표시됩니다.</div>
          : <div className="empty"><b>새 신청이 없습니다</b>새로고침을 눌러 다시 확인하세요.</div>)}
        {L.map(r => (
          <RequestCard key={r.id} r={r} showAssignee={admin} actions={admin ? <>
            <MapLink addr={r.addr} />
            <button className="btn sm ghost" onClick={() => setEditing(r)}>수정</button>
            <button className="btn sm danger" onClick={() => del(r)}>삭제</button>
          </> : <>
            {r.status === '신규' && <button className="btn sm" onClick={() => dispatch(r)}>출동 시작</button>}
            {r.status !== '완료' && <MapLink addr={r.addr} />}
            {r.status === '완료' && <button className="btn sm ghost" onClick={() => setStatus(r, '신규')}>완료 취소</button>}
          </>} />
        ))}
      </div>
    </section>
  );
}

/* ---- 관리자: 신청 추가/수정 폼 ---- */
function RequestForm({ target, onClose, onSaved }: { target: Request | 'new'; onClose: () => void; onSaved: () => void }) {
  const isNew = target === 'new';
  const r = isNew ? null : target;
  const { toast } = useUi();
  const [f, setF] = useState({
    name: r?.name ?? '', phone: r?.phone ?? '', addr: r?.addr ?? '', wish: r?.wish ?? '',
    memo: (r?.extras ?? '').replace(/^메모: /, ''), status: (r?.status ?? '신규') as ReqStatus, assignee: r?.assignee_name ?? '',
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.addr.trim()) return toast('주소를 입력하세요');
    setBusy(true);
    try {
      const base = { name: f.name.trim(), phone: f.phone.trim(), addr: f.addr.trim(), wish: f.wish.trim() };
      // 구글 폼 건은 문의사항(extras)을 보존, 수동 건은 메모로 저장
      const extras = r?.source === 'form' ? r.extras : (f.memo.trim() ? '메모: ' + f.memo.trim() : '');
      if (isNew) await api.createRequest({ ...base, extras });
      else await api.updateRequest(r!.id, { ...base, extras, status: f.status, assignee_name: f.assignee.trim() || null, ...(f.status === '신규' ? { assignee_id: null, assignee_name: null } : {}) });
      toast(isNew ? '신청이 추가되었습니다' : '수정되었습니다'); onSaved();
    } catch (ex) { toast('실패: ' + (ex as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <form className="card narrow" onSubmit={submit} noValidate>
      <h3 style={{ margin: '0 0 10px', fontSize: 15, color: 'var(--deep)' }}>{isNew ? '신청 수동 추가' : '신청 수정'}</h3>
      <div className="field"><label>이름</label><input value={f.name} onChange={set('name')} autoFocus /></div>
      <div className="field"><label>연락처</label><input value={f.phone} onChange={set('phone')} inputMode="tel" placeholder="010-0000-0000" /></div>
      <div className="field"><label>주소</label><input value={f.addr} onChange={set('addr')} /></div>
      <div className="field"><label>희망 방문일 (선택)</label><input value={f.wish} onChange={set('wish')} /></div>
      {r?.source === 'form'
        ? (r.extras && <div className="field"><label>폼 응답 항목</label><div className="note" style={{ marginTop: 0 }}>{r.extras}</div></div>)
        : <div className="field"><label>메모 (선택)</label><input value={f.memo} onChange={set('memo')} /></div>}
      {!isNew && (
        <div className="two" style={{ marginBottom: 14 }}>
          <div><label>상태</label><select value={f.status} onChange={set('status')}><option>신규</option><option>출동중</option><option>완료</option></select></div>
          <div><label>담당 기사 (선택)</label><input value={f.assignee} onChange={set('assignee')} placeholder="이름" /></div>
        </div>
      )}
      <div className="row"><button className="btn sm" type="submit" disabled={busy}>저장</button><button className="btn sm ghost" type="button" onClick={onClose}>취소</button></div>
    </form>
  );
}
