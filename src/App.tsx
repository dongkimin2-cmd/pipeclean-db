import { useEffect, useState } from 'react';
import { api, isMock } from './api';
import { useAuth } from './lib/auth';
import { DataProvider, useRequests } from './lib/data';
import { go, useHash } from './lib/router';
import type { Record, Request } from './lib/types';
import Login from './pages/Login';
import Pending from './pages/Pending';
import RecordDetail from './pages/RecordDetail';
import RecordForm, { type FormTask } from './pages/RecordForm';
import Records from './pages/Records';
import Requests from './pages/Requests';
import Techs from './pages/Techs';
import Work, { useMyWork } from './pages/Work';

export default function App() {
  const { me, loading } = useAuth();
  return (
    <>
      {isMock && <div className="mockbar">목업 모드 — 서버에 저장되지 않습니다 (.env 에 Supabase 정보를 넣으면 실제 모드로 동작)</div>}
      {loading ? <main><div className="loading">불러오는 중…</div></main>
        : !me ? <><Header /><main><Login /></main></>
        : !me.approved ? <><Header /><main><Pending /></main></>
        : <DataProvider><Shell /></DataProvider>}
    </>
  );
}

function Header({ children }: { children?: React.ReactNode }) {
  const { me, signOut } = useAuth();
  return (
    <header>
      <div className="hrow">
        <h1>배관세정 데이터베이스</h1>
        {me && <div className="userchip"><span>{me.role === 'admin' && me.name !== '관리자' ? '관리자 ' : ''}{me.name}</span><button onClick={signOut}>로그아웃</button></div>}
      </div>
      {children}
    </header>
  );
}

function Shell() {
  const { me } = useAuth();
  const admin = me!.role === 'admin';
  const { parts } = useHash();
  const { requests } = useRequests();
  const mine = useMyWork();
  const [task, setTask] = useState<FormTask | null>(null);
  const [taskSeq, setTaskSeq] = useState(0);
  const [waiting, setWaiting] = useState(0);

  // 관리자: 승인 대기 인원 배지
  useEffect(() => {
    if (!admin) return;
    const load = () => api.listProfiles().then(l => setWaiting(l.filter(p => !p.approved).length)).catch(() => {});
    load(); const t = setInterval(load, 60_000); return () => clearInterval(t);
  }, [admin, parts[0]]);

  // 라우팅 기본값·권한
  let view = parts[0] ?? '';
  if (!view) { view = admin ? 'new' : 'work'; }
  if (!admin && (view === 'records' || view === 'techs')) view = 'requests';
  const newCount = requests.filter(r => r.status === '신규').length;

  const startWork = (r: Request) => { setTask({ kind: 'req', req: r }); setTaskSeq(s => s + 1); go('/new'); };
  const editRecord = (r: Record) => { setTask({ kind: 'edit', record: r }); setTaskSeq(s => s + 1); go('/new'); };
  const onFormDone = (result: 'saved' | 'cancel', wasEdit: boolean) => {
    setTask(null);
    go(admin ? (result === 'saved' || wasEdit ? '/records' : '/new') : '/work');
  };
  const homeTab = admin ? 'new' : 'work';
  const tab = (v: string, long: string, short: string, on: boolean, badge?: number, badgeCls = '') => (
    <button className={on ? 'on' : ''} onClick={() => go('/' + v)}>
      <span className="long">{long}</span><span className="short">{short}</span>
      {badge ? <> <span className={'badge ' + badgeCls}>{badge}</span></> : null}
    </button>
  );

  return (
    <>
      <Header>
        <nav>
          {tab(homeTab, admin ? '입력' : '진행 중', admin ? '입력' : '진행 중', view === 'new' || view === 'work', admin ? 0 : mine.length, 'work')}
          {tab('requests', '신청 목록', '신청', view === 'requests', newCount)}
          {admin && tab('records', '기록 목록', '기록', view === 'records')}
          {admin && tab('techs', '기사 관리', '기사', view === 'techs', waiting)}
        </nav>
      </Header>
      <main>
        {/* 입력 폼은 항상 마운트 — 탭을 옮겨도 입력 중인 내용이 유지됨 */}
        <div hidden={view !== 'new'}><RecordForm task={task} taskSeq={taskSeq} onDone={onFormDone} /></div>
        {view === 'work' && <Work onStart={startWork} />}
        {view === 'requests' && <Requests />}
        {view === 'records' && (parts[1] ? <RecordDetail id={parts[1]} onEdit={editRecord} /> : <Records />)}
        {view === 'techs' && <Techs />}
      </main>
    </>
  );
}
