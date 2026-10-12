import { Fragment, useEffect, useState } from 'react';
import { Pager, usePaging } from '../components/ListTools';
import { api } from '../api';
import { AccountForm, type AccountPatch } from '../components/AccountForm';
import { VacationEditor, fmtRange, useVacations } from '../components/Vacations';
import { go } from '../lib/router';
import { useMe } from '../lib/auth';
import { useRequests } from '../lib/data';
import { fmtTs, telHref, today } from '../lib/format';
import type { Profile } from '../lib/types';
import { useUi } from '../lib/ui';

/** 관리자: 기사 계정 승인·역할 관리 */
export default function Techs() {
  const me = useMe();
  const { toast, confirm } = useUi();
  const [list, setList] = useState<Profile[] | null>(null);
  const [editId, setEditId] = useState<string | null>(null);   // 관리자가 수정 중인 기사 계정
  const { requests } = useRequests();
  // 32차: 기사별 휴가 — 승인된 계정 행의 "휴가" 버튼으로 편집기를 엶
  const vac = useVacations();
  const [vacId, setVacId] = useState<string | null>(null);
  const t0 = today();
  const vacOf = (p: Profile) => vac.list.filter(v => v.tech_id === p.id && v.end_day >= t0).sort((a, b) => a.start_day.localeCompare(b.start_day));
  /** 출동 중인 건이 있는 기사는 계정 정보를 바꿀 수 없음 (관리자도) */
  const busyOf = (p: Profile) => requests.filter(r => r.status === '출동중' && (r.assignee_id === p.id || (!r.assignee_id && r.assignee_name === p.name))).length;

  const load = () => api.listProfiles().then(setList).catch(e => toast('불러오기 실패: ' + e.message));
  useEffect(() => { load(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, []);

  async function patch(p: Profile, ch: { approved?: boolean; role?: 'tech' | 'admin' }, msg: string) {
    try { await api.setProfile(p.id, ch); toast(msg); await load(); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  /** 관리자가 다른 기사 계정을 고침 — 이름·연락처는 profiles, 이메일·비밀번호는 서버 함수 */
  async function saveOther(p: Profile, patch: AccountPatch) {
    if (busyOf(p)) throw new Error('출동 중인 건이 있어 지금은 수정할 수 없습니다');
    if (patch.name !== undefined || patch.phone !== undefined) await api.setProfile(p.id, { name: patch.name, phone: patch.phone });
    if (patch.email || patch.password) await api.adminUpdateAuth(p.id, { email: patch.email, password: patch.password });
    toast(p.name + ' 계정을 수정했습니다'); setEditId(null); await load();
  }
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'wait' | 'active' | 'admin' | 'tech'>('all');
  const [sort, setSort] = useState<'new' | 'old' | 'name'>('new');
  const qq = q.trim().toLowerCase(), qd = qq.replace(/\D/g, '');
  const shown = (list ?? [])
    .filter(p => filter === 'all' ? true : filter === 'wait' ? !p.approved : filter === 'active' ? p.approved : filter === 'admin' ? p.role === 'admin' : p.role === 'tech')
    .filter(p => !qq || [p.name, p.email ?? '', p.phone].join(' ').toLowerCase().includes(qq) || (qd.length >= 3 && p.phone.replace(/\D/g, '').includes(qd)))
    .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'ko') : sort === 'old' ? a.created_at.localeCompare(b.created_at) : b.created_at.localeCompare(a.created_at));
  const pg = usePaging(shown, q + filter + sort);
  const waitingAll = (list ?? []).filter(p => !p.approved).length;
  const waiting = pg.items.filter(p => !p.approved), active = pg.items.filter(p => p.approved);

  const Row = ({ p }: { p: Profile }) => (<>
    <div className={'tech' + (p.approved ? '' : ' wait')}>
      <div className="tinfo">
        <div className="tname">{p.name} {p.id === me.id && <span className="note" style={{ display: 'inline', marginLeft: 4 }}>(나)</span>}</div>
        <div className="temail">{p.email}{p.phone ? <> · <a href={telHref(p.phone)}>{p.phone}</a></> : <> · <span style={{ color: 'var(--rust)' }}>연락처 없음</span></>}<span className="tdate">가입 {fmtTs(p.created_at)}</span></div>
        {vacOf(p).length > 0 && <div className="tvac">휴가 {vacOf(p).slice(0, 3).map(fmtRange).join(' · ')}{vacOf(p).length > 3 ? ` 외 ${vacOf(p).length - 3}건` : ''}</div>}
      </div>
      <span className={'trole' + (p.role === 'admin' ? ' admin' : '')}>{p.role === 'admin' ? '관리자' : '기사'}</span>
      {!p.approved && <button className="btn sm" onClick={() => patch(p, { approved: true }, p.name + ' 승인됨')}>승인</button>}
      {p.approved && <button className="btn sm ghost vacbtn" onClick={() => { setVacId(vacId === p.id ? null : p.id); setEditId(null); }} aria-expanded={vacId === p.id}>{vacId === p.id ? '닫기' : vacOf(p).length ? `휴가 (${vacOf(p).length})` : '휴가'}</button>}
      {p.id === me.id && <button className="btn sm ghost" onClick={() => go('/me')}>내 정보</button>}
      {p.id !== me.id && p.role !== 'admin' && <button className="btn sm ghost" onClick={() => { const b = busyOf(p); if (b) return toast(`${p.name} 기사는 출동 중인 건이 ${b}건 있어 지금은 수정할 수 없습니다`); setEditId(editId === p.id ? null : p.id); setVacId(null); }}>{editId === p.id ? '닫기' : '수정'}</button>}
      {p.approved && p.id !== me.id && <>
        <button className="btn sm ghost" onClick={() => patch(p, { role: p.role === 'admin' ? 'tech' : 'admin' }, '역할을 변경했습니다')}>{p.role === 'admin' ? '기사로' : '관리자로'}</button>
        <button className="btn sm danger" onClick={async () => { if (await confirm(`${p.name} 계정의 접근을 차단할까요? 기록은 남습니다.`, '차단')) patch(p, { approved: false }, '차단되었습니다'); }}>차단</button>
      </>}
    </div>
    {editId === p.id && <div className="sizes-editor acctedit"><div className="note" style={{ marginTop: 0, marginBottom: 8 }}>{p.name} 계정 수정 — 이메일을 바꾸면 그 기사는 새 이메일로 로그인합니다. 비밀번호는 바꿀 때만 입력하세요.</div><AccountForm key={p.id} p={p} onSave={patch2 => saveOther(p, patch2)} onCancel={() => setEditId(null)} /></div>}
  </>);

  return (
    <section className="techlist">
      {list === null && <div className="loading">불러오는 중…</div>}
      {list && <>
        {vac.error && <div className="warn">휴가 목록을 불러오지 못했습니다: {vac.error}</div>}
        <div className="toolbar">
          <input className="search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="검색: 이름, 이메일, 연락처" aria-label="검색" />
          <select value={filter} onChange={e => setFilter(e.target.value as typeof filter)} aria-label="필터">
            <option value="all">전체 ({list.length})</option><option value="wait">승인 대기 ({waitingAll})</option><option value="active">사용 중 ({list.length - waitingAll})</option>
            <option value="admin">관리자</option><option value="tech">기사</option>
          </select>
          <select value={sort} onChange={e => setSort(e.target.value as typeof sort)} aria-label="정렬">
            <option value="new">가입일 최신순</option><option value="old">가입일 오래된순</option><option value="name">이름순</option>
          </select>
        </div>
        {(qq || filter !== 'all') && <div className="reqsum"><span className="note" style={{ margin: 0 }}>{shown.length}명 표시</span></div>}
        {!shown.length && <div className="empty"><b>조건에 맞는 계정이 없습니다</b>검색어나 필터를 바꿔 보세요.</div>}
        {waiting.length > 0 && <>
          <h3 style={{ margin: '4px 0 8px', fontSize: 15, color: 'var(--rust)' }}>승인 대기</h3>
          {waiting.map(p => <Row key={p.id} p={p} />)}
        </>}
        {active.length > 0 && <>
          <h3 style={{ margin: '16px 0 8px', fontSize: 15, color: 'var(--deep)' }}>사용 중</h3>
          {active.map(p => <Fragment key={p.id}>
            <Row p={p} />
            {vacId === p.id && <div className="sizes-editor vacbox"><div className="note" style={{ marginTop: 0, marginBottom: 8 }}>{p.name} 휴가 — 휴가인 날에는 기사 지정 목록에 나오지 않고, 출동 가능한 기사가 전체에서 2명 미만이 되는 날은 신청 페이지에서 접수를 받지 않습니다.</div><VacationEditor techId={p.id} techName={p.name} vacations={vac.list} onChanged={vac.reload} mine={p.id === me.id} /></div>}
          </Fragment>)}
        </>}
        <Pager t={pg} />
      </>}
      <p className="note">기사는 앱에서 직접 가입하며, 여기서 승인해야 내 일정과 기록 입력을 사용할 수 있습니다. 차단해도 그 기사가 남긴 기록은 유지됩니다. 기사 계정의 이름·연락처·이메일·비밀번호는 "수정" 으로 고칠 수 있고(출동 중인 건이 있는 기사는 완료 후), 관리자 계정은 본인만 "내 정보" 에서 고칩니다. 휴가는 각 기사가 "내 정보" 에서 직접 넣거나 여기 "휴가" 버튼으로 대신 넣을 수 있습니다 — 휴가인 날에는 신청 목록의 기사 지정 목록에 나오지 않고, 승인된 계정(기사 + 관리자) 가운데 출동 가능한 사람이 2명 미만이 되는 날은 모든 단지의 신청 페이지 접수가 막힙니다.</p>
    </section>
  );
}
