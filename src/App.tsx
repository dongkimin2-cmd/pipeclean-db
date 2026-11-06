import { useEffect, useState } from 'react';
import { api, isMock } from './api';
import { useAuth } from './lib/auth';
import { DataProvider, useRequests } from './lib/data';
import { fmtPhone } from './lib/format';
import { PhoneInput } from './components/RequestFields';
import { Logo, APP_NAME } from './components/Logo';
import { go, useHash } from './lib/router';
import { installKeepPos } from './lib/keepPos';
import type { Request } from './lib/types';
import { useUi } from './lib/ui';
import Account from './pages/Account';
import Apply from './pages/Apply';
import Home from './pages/Home';
import Login from './pages/Login';
import Pending from './pages/Pending';
import RecordForm from './pages/RecordForm';
import Requests from './pages/Requests';
import Settings from './pages/Settings';
import Stats from './pages/Stats';
import Done from './pages/Done';
import MyDone from './pages/MyDone';
import Techs from './pages/Techs';
import Work, { useMyWork } from './pages/Work';

export default function App() {
  const { me, loading } = useAuth();
  const { parts } = useHash();
  useEffect(() => installKeepPos(), []);   // 48차: 펼치기/접기 버튼을 눌러도 화면이 튀지 않게
  const publicApply = parts[0] === 'apply';   // 공개 신청 페이지 — 로그인 여부와 무관하게 표시
  return (
    <>
      {isMock && <div className="mockbar">목업 모드 — 서버에 저장되지 않습니다 (.env 에 Supabase 정보를 넣으면 실제 모드로 동작)</div>}
      {publicApply ? <main className="bare"><Apply /></main>   // 신청 페이지는 자체 머리글(‹ 이전)
        : loading ? <main><div className="loading">불러오는 중…</div></main>
        : !me ? (parts[0] === 'login' ? <><Header /><main className="bare"><Login /><HomeLink /></main></> : <main className="bare"><Home /></main>)   // 첫 화면은 헤더 없이
        : !me.approved ? <><Header /><main><Pending /></main></>
        : <DataProvider><Shell /></DataProvider>}
    </>
  );
}

/** 하단 탭바 아이콘 (선형) */
function TabIcon({ k }: { k: string }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (k) {
    case 'work': return <svg viewBox="0 0 24 24" {...p}><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8.5 14.5l2.2 2.2 4.3-4.4"/></svg>;   // 달력 + 체크 = 내 일정(41차)
    case 'requests': return <svg viewBox="0 0 24 24" {...p}><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>;
    case 'techs': return <svg viewBox="0 0 24 24" {...p}><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.5a5 5 0 0 1 6 4.5"/></svg>;
    case 'mydone':
    case 'done': return <svg viewBox="0 0 24 24" {...p}><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 12.5l2.5 2.5L16 9.5"/></svg>;   // 완료 기록
    case 'stats': return <svg viewBox="0 0 24 24" {...p}><path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/></svg>;   // 원형 그래프 = 현황
    case 'settings': return <svg viewBox="0 0 24 24" {...p}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>;
    default: return <svg viewBox="0 0 24 24" {...p}><circle cx="12" cy="12" r="9"/></svg>;
  }
}

/** 신청·로그인 페이지 하단 — 첫 화면으로 */
function HomeLink() {
  return <p className="apply-link"><button type="button" className="linkbtn" onClick={() => go('/')}>← 홈으로</button></p>;
}

function Header({ children }: { children?: React.ReactNode }) {
  const { me, signOut } = useAuth();
  return (
    <header>
      <div className="hrow">
        <h1><Logo height={36} /><span className="sr">{APP_NAME}</span>{me?.approved && <span className="rolechip">{me.role === 'admin' ? '관리자' : '기사'}</span>}</h1>
        {me && <div className="userchip"><span>{me.role === 'admin' && me.name !== '관리자' ? '관리자 ' : ''}{me.name}</span>{me.approved && <button onClick={() => go('/me')}>내 정보</button>}<button onClick={signOut}>로그아웃</button></div>}
      </div>
      {children}
    </header>
  );
}

/** 연락처 없이 가입한 기존 계정용 — 한 번 등록하면 사라짐. 완료 리포트·메일에 기사 연락처로 표시 */
function PhonePrompt() {
  const { refresh } = useAuth();
  const { toast } = useUi();
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    const digits = phone.replace(/\D/g, '');
    if (digits.length !== 11) return toast('연락처 8자리를 모두 입력하세요 (010-0000-0000)');
    setBusy(true);
    try { await api.updateMyProfile({ phone: fmtPhone(digits) }); await refresh(); toast('연락처를 등록했습니다'); }
    catch (e) { toast('등록 실패: ' + (e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <div className="banner edit">
      <div className="bt">
        <div className="bk">연락처 등록 필요</div>
        <div className="bs">완료 리포트와 알림 메일에 기사 연락처로 표시됩니다.</div>
        <div className="row" style={{ marginTop: 6 }}>
          <PhoneInput value={phone} onChange={setPhone} onKeyDown={e => { if (e.key === 'Enter') save(); }} />
          <button className="btn sm" onClick={save} disabled={busy}>{busy ? '…' : '등록'}</button>
        </div>
      </div>
    </div>
  );
}

function Shell() {
  const { me } = useAuth();
  const admin = me!.role === 'admin';
  const { parts } = useHash();
  const { requests } = useRequests();
  const mine = useMyWork();
  const [task, setTask] = useState<Request | null>(null);
  const [taskSeq, setTaskSeq] = useState(0);
  const [waiting, setWaiting] = useState(0);

  // 관리자: 승인 대기 인원 배지
  useEffect(() => {
    if (!admin) return;
    const load = () => api.listProfiles().then(l => setWaiting(l.filter(p => !p.approved).length)).catch(() => {});
    load(); const t = setInterval(load, 60_000); return () => clearInterval(t);
  }, [admin, parts[0]]);

  // 라우팅 기본값·권한 (41차). 관리자 = 신청 목록(기사 지정) · 내 일정 · 기사 관리 · 현황 · 완료 기록 · 설정 / 기사 = 내 일정 · 완료 목록
  //  신청 목록은 관리자만 — 기사가 #/requests 등 관리자 주소로 오면 내 일정으로. 관리자도 출동하므로 내 일정·시공 결과 입력을 같이 씀
  let view = parts[0] ?? '';
  if (!view) view = admin ? 'requests' : 'work';
  if (admin && view === 'mydone') view = 'done';
  if (!admin && (view === 'requests' || view === 'techs' || view === 'settings' || view === 'stats' || view === 'done')) view = 'work';
  if (view === 'new' && !task) view = 'work';     // 시공 결과 입력은 "내 일정" 탭의 건에서만
  if (!['work', 'new', 'requests', 'techs', 'settings', 'stats', 'done', 'mydone', 'me'].includes(view)) view = admin ? 'requests' : 'work';   // 옛 주소(#/records 등)
  const newCount = requests.filter(r => r.status === '신규').length;

  const startWork = (r: Request) => { setTask(r); setTaskSeq(s => s + 1); go('/new'); };
  const onFormDone = () => { setTask(null); go('/work'); };
  const tab = (v: string, label: string, on: boolean, badge?: number, badgeCls = '') => (
    <button className={on ? 'on' : ''} onClick={() => go('/' + v)}>
      <span className="icowrap"><TabIcon k={v} />{badge ? <span className={'badge ' + badgeCls}>{badge}</span> : null}</span>
      <span>{label}</span>
    </button>
  );

  return (
    <>
      <Header />
      <nav className="tabbar">
          {admin && tab('requests', '신청 목록', view === 'requests', newCount)}
          {tab('work', '내 일정', view === 'new' || view === 'work', mine.length, 'work')}
          {!admin && tab('mydone', '완료 목록', view === 'mydone')}
          {admin && tab('techs', '기사 관리', view === 'techs', waiting)}
          {admin && tab('stats', '현황', view === 'stats')}
          {admin && tab('done', '완료 기록', view === 'done')}
          {admin && tab('settings', '설정', view === 'settings')}
      </nav>
      <main>
        {!me!.phone && <PhonePrompt />}
        {/* 입력 폼은 항상 마운트 — 탭을 옮겨도 입력 중인 내용이 유지됨 */}
        <div hidden={view !== 'new'}><RecordForm task={task} taskSeq={taskSeq} onDone={onFormDone} /></div>
        {view === 'work' && <Work onStart={startWork} />}
        {view === 'requests' && <Requests />}
        {view === 'techs' && <Techs />}
        {view === 'stats' && <Stats />}
        {view === 'done' && <Done />}
        {view === 'mydone' && <MyDone />}
        {view === 'settings' && <Settings />}
        {view === 'me' && <Account />}
      </main>
    </>
  );
}
