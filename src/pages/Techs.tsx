import { Fragment, useEffect, useState } from 'react';
import { Pager, usePaging } from '../components/ListTools';
import { api } from '../api';
import { AccountForm, type AccountPatch } from '../components/AccountForm';
import { VacationEditor, WeeklyOffEditor, fmtRange, useVacations } from '../components/Vacations';
import { TeamsCard } from '../components/Teams';
import { useTeams } from '../components/TeamPicker';
import { go } from '../lib/router';
import { useMe } from '../lib/auth';
import { useRequests } from '../lib/data';
import { fmtTs, fmtWish, telHref, today } from '../lib/format';
import { fmtWeeklyOff, priceOfRequest, type Profile, type Request } from '../lib/types';
import { anchorPos, useKeepPos } from '../lib/keepPos';
import { useUi } from '../lib/ui';
import { workDay, workTime } from './Done';

/** 관리자: 기사 계정 승인·역할 관리. 44차: "차단"(승인 대기로 되돌림) → "삭제"(계정 자체를 지움, 기록의 이름은 남음) — 승인 대기 계정도 삭제(가입 거절) 가능.
 *  45차: 맨 위 "출동 팀" 카드(2인 1조 정·부 묶기) · 기사 행에 "완료 N건" 버튼 → 그 기사가 정·부로 완료한 건 펼침 */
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
  const woffOf = (p: Profile) => vac.offs.filter(w => w.tech_id === p.id).sort((a, b) => a.dow - b.dow || a.slot.localeCompare(b.slot));   // 47차: 요일 휴무
  /** 출동 중인 건이 있는 기사는 계정 정보를 바꿀 수 없음 (관리자도) */
  const busyOf = (p: Profile) => requests.filter(r => r.status === '출동중' && (r.assignee_id === p.id || (!r.assignee_id && r.assignee_name === p.name))).length;
  // 45차: 출동 팀 · 기사별 완료 건 펼침
  const tms = useTeams();
  const [doneId, setDoneId] = useState<string | null>(null);
  const [settleId, setSettleId] = useState<string | null>(null);   // 48차: 지난 정산 기간 목록을 펼친 기사
  useKeepPos();   // 48차: 기사 카드의 펼치기/접기 버튼을 눌러도 화면이 튀지 않게
  /** 48차: 정산 기간 — 매달 29일에 정산 → 기간 = 전달 30일 ~ 이달 29일(2월 등 29일이 없는 달은 말일까지, 다음 기간은 그 다음 날부터). k = 0 이번 기간, 1 직전 … */
  const settlePeriods = (() => {
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const endOf = (y: number, m: number) => `${y}-${pad2(m)}-${pad2(Math.min(29, new Date(y, m, 0).getDate()))}`;   // m: 1~12
    const nextDay = (ymd: string) => { const d = new Date(ymd + 'T00:00:00'); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
    const now = new Date(); let y = now.getFullYear(), m = now.getMonth() + 1;
    if (t0 > endOf(y, m)) { m++; if (m > 12) { m = 1; y++; } }   // 30·31일이면 다음 달 29일에 끝나는 기간
    const out: { start: string; end: string; label: string }[] = [];
    for (let k = 0; k < 13; k++) {
      const end = endOf(y, m); const pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y; const start = nextDay(endOf(py, pm));
      out.push({ start, end, label: `${Number(start.slice(5, 7))}/${Number(start.slice(8))}~${Number(end.slice(5, 7))}/${Number(end.slice(8))}` });
      m = pm; y = py;
    }
    return out;
  })();
  const doneDay = (r: Request) => r.record?.work_date || (r.completed_at ? r.completed_at.slice(0, 10) : '');
  const settleCount = (p: Profile, k: number) => { const { start, end } = settlePeriods[k]; return doneOf(p).filter(r => { const d = doneDay(r); return d >= start && d <= end; }).length; };
  const teamOf = (p: Profile) => { const t = tms.teams.find(x => x.lead_id === p.id || x.sub_id === p.id); return t ? `${t.name} ${t.lead_id === p.id ? '정' : '부'}` : ''; };
  /** 그 기사가 정 또는 부로 완료한 건(완료 기록과 같은 기준 — 이름만 남은 옛 건·삭제 계정 건도 이름으로 맞춤). 시공일 최신순 */
  const doneOf = (p: Profile) => requests.filter(r => r.status === '완료' && (r.assignee_id === p.id || r.assignee2_id === p.id || ((!r.assignee_id || !r.assignee2_id) && (r.assignee_name === p.name || r.assignee2_name === p.name)) || (!r.assignee_id && !r.assignee_name && r.record?.worker_name === p.name)))
    .sort((a, b) => (workDay(b) + workTime(b)).localeCompare(workDay(a) + workTime(a)));

  const load = () => api.listProfiles().then(setList).catch(e => toast('불러오기 실패: ' + e.message));
  useEffect(() => { load(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, []);

  async function patch(p: Profile, ch: { approved?: boolean; role?: 'tech' | 'admin' }, msg: string) {
    try { await api.setProfile(p.id, ch); toast(msg); await load(); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  /** 관리자가 다른 기사 계정을 고침 — 이름·연락처는 profiles, 이메일·비밀번호는 서버 함수 */
  /** 44차: 계정 삭제 — 본인·다른 관리자·출동 중인 기사는 서버가 거절. 지정된 미완료 일정은 담당이 풀려 신청 목록에서 다시 지정해야 함 */
  async function remove(p: Profile) {
    const b = busyOf(p); if (b) return toast(`${p.name} 기사는 출동 중인 건이 ${b}건 있어 삭제할 수 없습니다 — 완료 후 다시 시도하세요`);
    const jobs = requests.filter(r => r.status === '접수완료' && (r.assignee_id === p.id || r.assignee2_id === p.id)).length;
    if (!await confirm(`${p.name} 계정을 삭제할까요?\n삭제하면 더 이상 로그인할 수 없고 되돌릴 수 없습니다. 완료 기록의 기사 이름은 그대로 남습니다.${jobs ? `\n이 기사에게 지정된 일정 ${jobs}건은 담당이 풀리니 신청 목록에서 다시 지정하세요.` : ''}${p.approved ? '' : '\n(승인 대기 계정 — 가입을 거절합니다)'}`, '삭제')) return;
    try { await api.adminDeleteUser(p.id); toast(`${p.name} 계정을 삭제했습니다`); await load(); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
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
        {woffOf(p).length > 0 && <div className="tvac woff">휴무 {woffOf(p).map(fmtWeeklyOff).join(' · ')}</div>}
        {p.approved && <div className="tsettle" data-tech={p.name}>정산 {settlePeriods[0].label} · 완료 <b>{settleCount(p, 0)}</b>건
          <button type="button" className="linkbtn" onClick={() => setSettleId(settleId === p.id ? null : p.id)} aria-expanded={settleId === p.id}>{settleId === p.id ? '닫기' : '지난 기간'}</button>
          {settleId === p.id && <div className="tsettle-list">{settlePeriods.slice(1).map((pr, i) => <span key={pr.start}>{pr.label} · <b>{settleCount(p, i + 1)}</b>건</span>)}</div>}
        </div>}
      </div>
      {p.approved && teamOf(p) && <span className="trole team">{teamOf(p)}</span>}
      <span className={'trole' + (p.role === 'admin' ? ' admin' : '')}>{p.role === 'admin' ? '관리자' : '기사'}</span>
      <div className="acts">
      {p.approved && <button className="btn sm ghost donebtn" onClick={() => { setDoneId(doneId === p.id ? null : p.id); }} aria-expanded={doneId === p.id} disabled={!doneOf(p).length}>{doneId === p.id ? '닫기' : `완료 ${doneOf(p).length}건`}</button>}
      {!p.approved && <button className="btn sm" onClick={() => patch(p, { approved: true }, p.name + ' 승인됨')}>승인</button>}
      {!p.approved && p.id !== me.id && <button className="btn sm danger" onClick={() => remove(p)}>삭제</button>}
      {p.approved && <button className="btn sm ghost vacbtn" onClick={() => { setVacId(vacId === p.id ? null : p.id); setEditId(null); }} aria-expanded={vacId === p.id}>{vacId === p.id ? '닫기' : vacOf(p).length + woffOf(p).length ? `휴가·휴무 (${vacOf(p).length + woffOf(p).length})` : '휴가·휴무'}</button>}
      {p.id === me.id && <button className="btn sm ghost" onClick={() => go('/me')}>내 정보</button>}
      {p.id !== me.id && p.role !== 'admin' && <button className="btn sm ghost" onClick={() => { const b = busyOf(p); if (b) return toast(`${p.name} 기사는 출동 중인 건이 ${b}건 있어 지금은 수정할 수 없습니다`); setEditId(editId === p.id ? null : p.id); setVacId(null); }}>{editId === p.id ? '닫기' : '수정'}</button>}
      {p.approved && p.id !== me.id && <>
        <button className="btn sm ghost" onClick={() => patch(p, { role: p.role === 'admin' ? 'tech' : 'admin' }, '역할을 변경했습니다')}>{p.role === 'admin' ? '기사로' : '관리자로'}</button>
        {p.role !== 'admin' && <button className="btn sm danger" onClick={() => remove(p)}>삭제</button>}
      </>}
      </div>
    </div>
    {editId === p.id && <div className="sizes-editor acctedit"><div className="note" style={{ marginTop: 0, marginBottom: 8 }}>{p.name} 계정 수정 — 이메일을 바꾸면 그 기사는 새 이메일로 로그인합니다. 비밀번호는 바꿀 때만 입력하세요.</div><AccountForm key={p.id} p={p} onSave={patch2 => saveOther(p, patch2)} onCancel={() => setEditId(null)} /></div>}
  </>);

  return (
    <section className="techlist" onClickCapture={e => { const b = (e.target as Element).closest?.('button'); if (b && (b as HTMLButtonElement).type !== 'submit') anchorPos(b); }}>
      {list === null && <div className="loading">불러오는 중…</div>}
      {list && <>
        {tms.error && <div className="warn">출동 팀 목록을 불러오지 못했습니다: {tms.error}</div>}
        <TeamsCard teams={tms.teams} profiles={list} onChanged={tms.reload} />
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
            {vacId === p.id && <div className="sizes-editor vacbox"><div className="note" style={{ marginTop: 0, marginBottom: 8 }}>{p.name} 휴가·요일 휴무 — 휴가인 날(요일 휴무인 시간대)에는 기사 지정 목록에 나오지 않고 팀 자동 배정에서도 빠지며, 출동 가능한 기사가 전체에서 2명 미만이 되는 날(시간대)은 신청 페이지에서 접수를 받지 않습니다.</div><VacationEditor techId={p.id} techName={p.name} vacations={vac.list} offs={vac.offs} onChanged={vac.reload} mine={p.id === me.id} /><WeeklyOffEditor techId={p.id} techName={p.name} offs={vac.offs} vacations={vac.list} onChanged={vac.reload} mine={p.id === me.id} /></div>}
            {doneId === p.id && <TechDone p={p} list={doneOf(p)} />}
          </Fragment>)}
        </>}
        <Pager t={pg} />
      </>}
      <p className="note">기사는 앱에서 직접 가입하며, "완료 N건" 을 누르면 그 기사가 정·부로 시공을 마친 건을 시공일 최신순으로 펼쳐 봅니다(기록 수정·삭제는 완료 기록 탭에서). 출동 팀은 위 카드에서 2인씩 묶고, 단지별 팀 우선순위는 설정 탭 → 단지 정보에서 정합니다. 여기서 승인해야 내 일정과 기록 입력을 사용할 수 있습니다. "삭제" 는 계정을 완전히 지웁니다(되돌릴 수 없음, 출동 중인 기사는 완료 후) — 그 기사가 남긴 완료 기록의 이름은 유지되고, 지정만 된 일정은 담당이 풀립니다. 다른 관리자 계정은 삭제할 수 없습니다. 기사 계정의 이름·연락처·이메일·비밀번호는 "수정" 으로 고칠 수 있고(출동 중인 건이 있는 기사는 완료 후), 관리자 계정은 본인만 "내 정보" 에서 고칩니다. 휴가·요일 휴무는 각 기사가 "내 정보" 에서 직접 넣거나 여기 "휴가·휴무" 버튼으로 대신 넣을 수 있습니다 — 휴가인 날·요일 휴무인 시간대에는 신청 목록의 기사 지정 목록에 나오지 않고 팀 자동 배정에서도 빠지며, 승인된 계정(기사 + 관리자) 가운데 출동 가능한 사람이 2명 미만이 되는 날(시간대)은 모든 단지의 신청 페이지 접수가 막힙니다.</p>
    </section>
  );
}

/** 45차: 기사 한 명이 정·부로 완료한 건 목록 — 시공일(시간대) · 주소 · 역할 · 받은 금액 · 리포트 링크. 읽기 전용(수정·삭제는 완료 기록 탭) */
function TechDone({ p, list }: { p: Profile; list: Request[] }) {
  const [all, setAll] = useState(false);
  const LIMIT = 20;
  const shown = all ? list : list.slice(0, LIMIT);
  const role = (r: Request) => r.assignee_id === p.id || (!r.assignee_id && r.assignee_name === p.name) || (!r.assignee_id && !r.assignee_name && r.record?.worker_name === p.name) ? '정' : '부';
  const won = (n: number) => n ? n.toLocaleString('ko-KR') + '원' : '—';
  const sumLead = list.filter(r => role(r) === '정').reduce((a, r) => a + priceOfRequest(r), 0);
  return (
    <div className="sizes-editor donebox" data-tech={p.name}>
      <div className="note" style={{ marginTop: 0, marginBottom: 6 }}>{p.name} 완료 <b>{list.length}건</b> — 정 {list.filter(r => role(r) === '정').length}건 · 부 {list.filter(r => role(r) === '부').length}건 · 정으로 완료한 매출 {won(sumLead)}. 시공일 최신순.</div>
      <div className="donelist">
        {shown.map(r => {
          const t = workTime(r); const tm = t && t !== '99:99' ? ` ${t}` : '';
          return (
            <div key={r.id} className="donerow">
              <span className="dd">{fmtWish(workDay(r)).slice(5)}{tm}</span>
              <span className="da">{r.addr}</span>
              <span className={'drole ' + (role(r) === '정' ? 'lead' : 'sub')}>{role(r)}</span>
              <span className="dp">{won(priceOfRequest(r))}</span>
              {r.report_url ? <a className="dl" href={r.report_url} target="_blank" rel="noreferrer">리포트</a> : <span className="dl off">—</span>}
            </div>
          );
        })}
      </div>
      {list.length > LIMIT && !all && <div className="row" style={{ marginTop: 6 }}><button type="button" className="btn sm ghost" onClick={() => setAll(true)}>나머지 {list.length - LIMIT}건 더 보기</button></div>}
    </div>
  );
}
