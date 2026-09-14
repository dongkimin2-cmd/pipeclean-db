import { useEffect, useState } from 'react';
import { Pager, usePaging } from '../components/ListTools';
import { api } from '../api';
import { useMe } from '../lib/auth';
import { fmtTs, telHref } from '../lib/format';
import type { Profile } from '../lib/types';
import { useUi } from '../lib/ui';

/** 관리자: 기사 계정 승인·역할 관리 */
export default function Techs() {
  const me = useMe();
  const { toast, confirm } = useUi();
  const [list, setList] = useState<Profile[] | null>(null);

  const load = () => api.listProfiles().then(setList).catch(e => toast('불러오기 실패: ' + e.message));
  useEffect(() => { load(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, []);

  async function patch(p: Profile, ch: { approved?: boolean; role?: 'tech' | 'admin' }, msg: string) {
    try { await api.setProfile(p.id, ch); toast(msg); await load(); }
    catch (e) { toast('실패: ' + (e as Error).message); }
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

  const Row = ({ p }: { p: Profile }) => (
    <div className={'tech' + (p.approved ? '' : ' wait')}>
      <div className="tinfo">
        <div className="tname">{p.name} {p.id === me.id && <span className="note" style={{ display: 'inline', marginLeft: 4 }}>(나)</span>}</div>
        <div className="temail">{p.email}{p.phone ? <> · <a href={telHref(p.phone)}>{p.phone}</a></> : <> · <span style={{ color: 'var(--rust)' }}>연락처 없음</span></>}<span className="tdate">가입 {fmtTs(p.created_at)}</span></div>
      </div>
      <span className={'trole' + (p.role === 'admin' ? ' admin' : '')}>{p.role === 'admin' ? '관리자' : '기사'}</span>
      {!p.approved && <button className="btn sm" onClick={() => patch(p, { approved: true }, p.name + ' 승인됨')}>승인</button>}
      {p.approved && p.id !== me.id && <>
        <button className="btn sm ghost" onClick={() => patch(p, { role: p.role === 'admin' ? 'tech' : 'admin' }, '역할을 변경했습니다')}>{p.role === 'admin' ? '기사로' : '관리자로'}</button>
        <button className="btn sm danger" onClick={async () => { if (await confirm(`${p.name} 계정의 접근을 차단할까요? 기록은 남습니다.`, '차단')) patch(p, { approved: false }, '차단되었습니다'); }}>차단</button>
      </>}
    </div>
  );

  return (
    <section className="techlist">
      {list === null && <div className="loading">불러오는 중…</div>}
      {list && <>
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
          {active.map(p => <Row key={p.id} p={p} />)}
        </>}
        <Pager t={pg} />
      </>}
      <p className="note">기사는 앱에서 직접 가입하며, 여기서 승인해야 신청 목록과 기록 입력을 사용할 수 있습니다. 차단해도 그 기사가 남긴 기록은 유지됩니다.</p>
    </section>
  );
}
