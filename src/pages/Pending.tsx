import { useState } from 'react';
import { useAuth } from '../lib/auth';

export default function Pending() {
  const { me, refresh, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  return (
    <div className="card pending">
      <h2>승인 대기 중입니다</h2>
      <p><b>{me?.name}</b>({me?.email}) 계정의 가입 신청이 접수되었습니다.<br />관리자가 승인하면 신청 목록과 시공 기록 입력을 사용할 수 있습니다.</p>
      <div className="row" style={{ justifyContent: 'center' }}>
        <button className="btn sm" disabled={busy} onClick={async () => { setBusy(true); await refresh(); setBusy(false); }}>{busy ? '확인 중…' : '승인 여부 다시 확인'}</button>
        <button className="btn sm ghost" onClick={signOut}>로그아웃</button>
      </div>
    </div>
  );
}
