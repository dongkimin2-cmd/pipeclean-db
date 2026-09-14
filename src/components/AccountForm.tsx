import { useState, type FormEvent } from 'react';
import { fmtPhone } from '../lib/format';
import type { Profile } from '../lib/types';
import { PhoneInput } from './RequestFields';

export interface AccountPatch { name?: string; phone?: string; email?: string; password?: string }

/**
 * 계정 정보 편집 폼 — 이름 · 연락처 · 이메일 · 새 비밀번호.
 * 본인(내 정보)과 관리자의 기사 계정 수정이 같이 씀. 바뀐 항목만 onSave 에 넘김.
 * 기사 계정 이메일은 Gmail 로 고정(아이디만 입력), 관리자 계정은 주소 전체 입력.
 */
export function AccountForm({ p, onSave, onCancel, saveLabel = '저장' }: {
  p: Profile; onSave: (patch: AccountPatch) => Promise<void>; onCancel?: () => void; saveLabel?: string;
}) {
  const gmailOnly = p.role !== 'admin';
  const [name, setName] = useState(p.name);
  const [phone, setPhone] = useState(p.phone ?? '');
  const [email, setEmail] = useState(p.email ?? '');
  const [gid, setGid] = useState((p.email ?? '').replace(/@.*$/, ''));
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const newEmail = gmailOnly ? gid.trim().toLowerCase() + '@gmail.com' : email.trim().toLowerCase();

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null);
    const patch: AccountPatch = {};
    const n = name.replace(/\s+/g, ' ').trim();
    if (!n) return setErr('이름을 입력하세요');
    if (n !== p.name) patch.name = n;
    const digits = phone.replace(/\D/g, '');
    if (digits.length !== 11) return setErr('연락처 8자리를 모두 입력하세요 (010-0000-0000)');
    if (fmtPhone(digits) !== (p.phone ?? '')) patch.phone = fmtPhone(digits);
    if (gmailOnly && !/^[a-z0-9._+-]{3,}$/.test(gid.trim().toLowerCase())) return setErr('Gmail 아이디(@ 앞부분)를 입력하세요 — 영문·숫자·점만');
    if (!gmailOnly && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) return setErr('이메일 주소를 확인하세요');
    if (newEmail !== (p.email ?? '').toLowerCase()) patch.email = newEmail;
    if (pw || pw2) {
      if (pw.length < 6) return setErr('새 비밀번호는 6자 이상이어야 합니다');
      if (pw !== pw2) return setErr('새 비밀번호가 서로 다릅니다');
      patch.password = pw;
    }
    if (!Object.keys(patch).length) return setErr('바뀐 내용이 없습니다');
    setBusy(true);
    try { await onSave(patch); setPw(''); setPw2(''); }
    catch (ex) { setErr((ex as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <form className="acctform" onSubmit={submit} noValidate>
      <div className="field"><label>이름</label><input value={name} onChange={e => setName(e.target.value)} autoComplete="name" /></div>
      <div className="field"><label>연락처</label><PhoneInput value={phone} onChange={setPhone} /></div>
      {gmailOnly
        ? <div className="field"><label>Gmail 주소 (로그인 이메일 · 출동 일정 초대)</label>
            <div className="gmailwrap">
              <input value={gid} onChange={e => setGid(e.target.value.replace(/@.*$/, '').replace(/[^A-Za-z0-9._+-]/g, ''))} autoComplete="username" inputMode="email" aria-label="Gmail 아이디" />
              <span className="suffix">@gmail.com</span>
            </div></div>
        : <div className="field"><label>이메일 (로그인용)</label><input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" inputMode="email" /></div>}
      <div className="field"><label>새 비밀번호 <span style={{ fontWeight: 400 }}>(바꿀 때만 · 6자 이상)</span></label>
        <div className="pwwrap">
          <input type={showPw ? 'text' : 'password'} value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" aria-label="새 비밀번호" />
          <button type="button" className="pweye" onClick={() => setShowPw(v => !v)} aria-label={showPw ? '비밀번호 숨기기' : '비밀번호 보기'}>{showPw ? '숨김' : '보기'}</button>
        </div>
      </div>
      <div className="field"><label>새 비밀번호 확인</label><input type={showPw ? 'text' : 'password'} value={pw2} onChange={e => setPw2(e.target.value)} autoComplete="new-password" aria-label="새 비밀번호 확인" /></div>
      {err && <div className="err">{err}</div>}
      <div className="row" style={{ marginTop: 10 }}>
        {onCancel && <button type="button" className="btn sm ghost" onClick={onCancel}>취소</button>}
        <span style={{ flex: 1 }} />
        <button className="btn sm" type="submit" disabled={busy}>{busy ? '저장 중…' : saveLabel}</button>
      </div>
    </form>
  );
}
