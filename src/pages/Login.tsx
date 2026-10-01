import { useState, type FormEvent } from 'react';
import { api, isMock } from '../api';
import { fmtPhone } from '../lib/format';
import { keepLogin, setKeepLogin } from '../lib/authStorage';
import { PhoneInput } from '../components/RequestFields';

/** 로그인 — 기본은 이메일+비밀번호. 기사 가입은 Gmail 로 고정(아이디만 입력, @gmail.com 자동) — 출동 일정이 그 주소의 구글 캘린더로 초대됨.
 *  Google OAuth 버튼은 Netlify 환경변수 VITE_GOOGLE_LOGIN=1 일 때만 표시 (Google Cloud OAuth 설정을 마친 뒤 켜기) */
const GOOGLE_LOGIN = import.meta.env.VITE_GOOGLE_LOGIN === '1';

export default function Login() {
  const [mode, setMode] = useState<'google' | 'in' | 'up'>(GOOGLE_LOGIN ? 'google' : 'in');
  const [email, setEmail] = useState('');
  const [gid, setGid] = useState('');   // 가입용 Gmail 아이디 (@ 앞부분)
  const signupEmail = gid.trim().toLowerCase() + '@gmail.com';
  const [pw, setPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [keep, setKeep] = useState(keepLogin());   // 28차 로그인 유지(기본 켜짐)
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function google() {
    setErr(null); setBusy(true);
    try { await api.signInWithGoogle(); }    // 실제 모드에서는 구글 로그인 페이지로 이동
    catch (ex) { setErr((ex as Error).message); setBusy(false); }
  }
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null);
    if (mode === 'up' && !/^[a-z0-9._+-]{3,}$/.test(gid.trim().toLowerCase())) return setErr('Gmail 아이디(@ 앞부분)를 입력하세요 — 영문·숫자·점만');
    if (mode === 'in' && !email.trim()) return setErr('이메일을 입력하세요');
    if (pw.length < 6) return setErr('비밀번호는 6자 이상이어야 합니다');
    if (mode === 'up' && !name.trim()) return setErr('이름을 입력하세요');
    const digits = phone.replace(/\D/g, '');
    if (mode === 'up' && digits.length !== 11) return setErr('연락처 8자리를 모두 입력하세요 (010-0000-0000)');
    setBusy(true);
    try {
      if (mode === 'up') await api.signUp(signupEmail, pw, name.trim(), fmtPhone(digits));
      else { setKeepLogin(keep); await api.signIn(email.trim(), pw); }
    } catch (ex) {
      const m = (ex as Error).message;
      setErr(/invalid login/i.test(m) ? '이메일 또는 비밀번호가 올바르지 않습니다'
        : /already registered/i.test(m) ? '이미 가입된 이메일입니다'
        : /rate limit/i.test(m) ? '잠시 후 다시 시도하세요' : m);
    } finally { setBusy(false); }
  }
  const go = (m: typeof mode) => { setMode(m); setErr(null); };

  return (
    <div className="card authform">
      <h2>{mode === 'up' ? '기사 가입' : '로그인'}</h2>
      {isMock && <p className="note" style={{ margin: '0 0 12px', textAlign: 'center' }}>목업 모드 — 이메일에 <b>admin</b>이 들어가면 관리자, <b>pending</b>이면 승인 대기, 그 외는 기사로 로그인됩니다.</p>}

      {mode === 'google' && <>
        <button className="btn google" type="button" onClick={google} disabled={busy}><GoogleMark /> Google 계정으로 계속하기</button>
        <p className="note" style={{ textAlign: 'center', margin: '10px 0 0' }}>
          처음이면 Google 로그인 후 관리자가 승인하면 사용할 수 있습니다.<br />출동 일정이 이 계정의 Google 캘린더에 등록됩니다.
        </p>
        <div className="or">또는</div>
        <div className="switch" style={{ marginTop: 0 }}>
          <button type="button" onClick={() => go('in')}>이메일로 로그인</button> · <button type="button" onClick={() => go('up')}>이메일로 가입</button>
        </div>
      </>}

      {mode !== 'google' && <>
        <form onSubmit={submit} noValidate>
          {mode === 'up' && <>
            <div className="field"><label>이름 (시공기사 칸에 표시됩니다)</label><input value={name} onChange={e => setName(e.target.value)} autoComplete="name" /></div>
            <div className="field"><label>연락처 (완료 리포트에 기사 연락처로 표시됩니다)</label><PhoneInput value={phone} onChange={setPhone} /></div>
          </>}
          {mode === 'up'
            ? <div className="field"><label>Gmail 주소 (출동 일정이 이 계정의 구글 캘린더로 초대됩니다)</label>
                <div className="gmailwrap">
                  <input value={gid} onChange={e => setGid(e.target.value.replace(/@.*$/, '').replace(/[^A-Za-z0-9._+-]/g, ''))} autoComplete="username" inputMode="email" placeholder="아이디" aria-label="Gmail 아이디" />
                  <span className="suffix">@gmail.com</span>
                </div></div>
            : <div className="field"><label>이메일</label><input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" inputMode="email" /></div>}
          <div className="field"><label>비밀번호{mode === 'up' && <span style={{ fontWeight: 400 }}> (6자 이상)</span>}</label>
            <div className="pwwrap">
              <input type={showPw ? 'text' : 'password'} value={pw} onChange={e => setPw(e.target.value)} autoComplete={mode === 'up' ? 'new-password' : 'current-password'} />
              <button type="button" className="pweye" onClick={() => setShowPw(v => !v)} aria-label={showPw ? '비밀번호 숨기기' : '비밀번호 보기'} title={showPw ? '숨기기' : '보기'}>{showPw ? '숨김' : '보기'}</button>
            </div>
          </div>
          {mode !== 'up' && <label className="keep"><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} />로그인 유지 <small>(끄면 브라우저 탭을 닫을 때 로그아웃)</small></label>}
          <button className="btn" type="submit" disabled={busy}>{busy ? '처리 중…' : mode === 'up' ? '가입 신청' : '로그인'}</button>
        </form>
        <div className="switch">
          {mode === 'in'
            ? <>처음이신가요? <button type="button" onClick={() => go('up')}>기사 가입</button>{GOOGLE_LOGIN && <> · <button type="button" onClick={() => go('google')}>Google 로그인</button></>}</>
            : <>이미 계정이 있나요? <button type="button" onClick={() => go('in')}>로그인</button>{GOOGLE_LOGIN && <> · <button type="button" onClick={() => go('google')}>Google 로그인</button></>}</>}
        </div>
        {mode === 'up' && <p className="note" style={{ textAlign: 'center' }}>가입 후 관리자가 승인하면 사용할 수 있습니다.<br />기사 계정은 Gmail 로만 가입할 수 있으며, 출동 시작 시 이 Gmail 의 구글 캘린더에 일정이 자동으로 초대됩니다.</p>}
      </>}
      {err && <div className="err" style={{ marginTop: 10 }}>{err}</div>}
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" style={{ verticalAlign: -3, marginRight: 8 }}>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17z" />
      <path fill="#FBBC05" d="M10.5 28.6c-.5-1.5-.8-3-.8-4.6s.3-3.1.8-4.6l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.3 0 11.7-2.1 15.6-5.7l-7.5-5.8c-2.1 1.4-4.8 2.3-8.1 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}
