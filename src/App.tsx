import { useEffect, useState } from 'react';
import { api, isMock } from './api';
import { useAuth } from './lib/auth';
import { DataProvider, useRequests } from './lib/data';
import { fmtPhone } from './lib/format';
import { PhoneInput } from './components/RequestFields';
import { go, useHash } from './lib/router';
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
import Techs from './pages/Techs';
import Work, { useMyWork } from './pages/Work';

export default function App() {
  const { me, loading } = useAuth();
  const { parts } = useHash();
  const publicApply = parts[0] === 'apply';   // 공개 신청 페이지 — 로그인 여부와 무관하게 표시
  return (
    <>
      {isMock && <div className="mockbar">목업 모드 — 서버에 저장되지 않습니다 (.env 에 Supabase 정보를 넣으면 실제 모드로 동작)</div>}
      {publicApply ? <><Header /><main><Apply /><HomeLink /></main></>
        : loading ? <main><div className="loading">불러오는 중…</div></main>
        : !me ? (parts[0] === 'login' ? <><Header /><main><Login /><HomeLink /></main></> : <main><Home /></main>)   // 첫 화면은 헤더 없이
        : !me.approved ? <><Header /><main><Pending /></main></>
        : <DataProvider><Shell /></DataProvider>}
    </>
  );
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
        <h1>배청고</h1>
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

  // 라우팅 기본값·권한. 관리자 = 신청 목록 · 기사 관리, 기사 = 진행 중 · 신청 목록
  let view = parts[0] ?? '';
  if (!view) view = admin ? 'requests' : 'work';
  if (admin && (view === 'work' || view === 'new')) view = 'requests';
  if (!admin && (view === 'techs' || view === 'settings')) view = 'requests';
  if (view === 'new' && !task) view = 'work';     // 시공 결과 입력은 "진행 중" 탭의 신청 건에서만
  if (!['work', 'new', 'requests', 'techs', 'settings', 'me'].includes(view)) view = admin ? 'requests' : 'work';   // 옛 주소(#/records 등)
  const newCount = requests.filter(r => r.status === '신규').length;

  const startWork = (r: Request) => { setTask(r); setTaskSeq(s => s + 1); go('/new'); };
  const onFormDone = () => { setTask(null); go('/work'); };
  const tab = (v: string, label: string, on: boolean, badge?: number, badgeCls = '') => (
    <button className={on ? 'on' : ''} onClick={() => go('/' + v)}>
      {label}{badge ? <> <span className={'badge ' + badgeCls}>{badge}</span></> : null}
    </button>
  );

  return (
    <>
      <Header>
        <nav>
          {!admin && tab('work', '진행 중', view === 'new' || view === 'work', mine.length, 'work')}
          {tab('requests', '신청 목록', view === 'requests', newCount)}
          {admin && tab('techs', '기사 관리', view === 'techs', waiting)}
          {admin && tab('settings', '설정', view === 'settings')}
        </nav>
      </Header>
      <main>
        {!me!.phone && <PhonePrompt />}
        {/* 입력 폼은 항상 마운트 — 탭을 옮겨도 입력 중인 내용이 유지됨 */}
        {!admin && <div hidden={view !== 'new'}><RecordForm task={task} taskSeq={taskSeq} onDone={onFormDone} /></div>}
        {view === 'work' && <Work onStart={startWork} />}
        {view === 'requests' && <Requests />}
        {view === 'techs' && <Techs />}
        {view === 'settings' && <Settings />}
        {view === 'me' && <Account />}
      </main>
    </>
  );
}
