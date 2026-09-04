import { useState, type FormEvent } from 'react';
import { api, isMock } from '../api';
import { fmtPhone } from '../lib/format';

export default function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null);
    if (!email.trim()) return setErr('이메일을 입력하세요');
    if (pw.length < 6) return setErr('비밀번호는 6자 이상이어야 합니다');
    if (mode === 'up' && !name.trim()) return setErr('이름을 입력하세요');
    const digits = phone.replace(/\D/g, '');
    if (mode === 'up' && digits.length < 9) return setErr('연락처(휴대폰 번호)를 입력하세요');
    setBusy(true);
    try {
      if (mode === 'in') await api.signIn(email.trim(), pw);
      else await api.signUp(email.trim(), pw, name.trim(), fmtPhone(digits));
    } catch (ex) {
      const m = (ex as Error).message;
      setErr(/invalid login/i.test(m) ? '이메일 또는 비밀번호가 올바르지 않습니다'
        : /already registered/i.test(m) ? '이미 가입된 이메일입니다'
        : /rate limit/i.test(m) ? '잠시 후 다시 시도하세요' : m);
    } finally { setBusy(false); }
  }

  return (
    <div className="card authform">
      <h2>{mode === 'in' ? '로그인' : '기사 가입'}</h2>
      {isMock && <p className="note" style={{ margin: '0 0 12px', textAlign: 'center' }}>목업 모드 — 이메일에 <b>admin</b>이 들어가면 관리자, <b>pending</b>이 들어가면 승인 대기로 로그인됩니다.</p>}
      <form onSubmit={submit} noValidate>
        {mode === 'up' && <>
          <div className="field"><label>이름 (시공기사 칸에 표시됩니다)</label><input value={name} onChange={e => setName(e.target.value)} autoComplete="name" /></div>
          <div className="field"><label>연락처 (완료 알림에 기사 연락처로 표시됩니다)</label><input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="010-0000-0000" autoComplete="tel" inputMode="tel" /></div>
        </>}
        <div className="field"><label>이메일</label><input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" inputMode="email" /></div>
        <div className="field"><label>비밀번호</label><input type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></div>
        {err && <div className="err">{err}</div>}
        <button className="btn" type="submit" disabled={busy}>{busy ? '처리 중…' : mode === 'in' ? '로그인' : '가입 신청'}</button>
      </form>
      <div className="switch">
        {mode === 'in'
          ? <>처음이신가요? <button type="button" onClick={() => { setMode('up'); setErr(null); }}>기사 가입</button></>
          : <>이미 계정이 있나요? <button type="button" onClick={() => { setMode('in'); setErr(null); }}>로그인</button></>}
      </div>
      {mode === 'up' && <p className="note" style={{ textAlign: 'center' }}>가입 후 관리자가 승인하면 사용할 수 있습니다.</p>}
    </div>
  );
}
