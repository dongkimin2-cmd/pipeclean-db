/** 완료 기록 수정 (36차, 관리자) — 완료 기록 탭의 "수정" 버튼으로 여는 창.
 *  고칠 수 있는 것: 시공일 · 출동 팀(정·부) · 받은 금액 · 계통별 탁도(세정 전·후) · 배관 재질 · 준공연도 · 비고.
 *  저장 순서: ① 앱 기록(requests.record, 정·부) → ② (선택) 구글 시공 기록 시트 행 갱신 + 리포트 PDF 재생성(lib/google.updateReport, 사진은 폴더의 기존 사진 그대로).
 *  ②가 실패해도 ①은 남고 안내만 띄움 — 현황·완료 기록 수치는 앱 기록 기준
 *  38·39차: r 없이 열면 "완료 기록 추가" — 신청·리포트 없이 바로 완료로 저장(api.createDoneRecord, source 'manual'). 구글 시트·드라이브에는 아무것도 만들지 않음.
 *  단지를 "등록 단지" 로 고르면(동·호 입력) 통계에 반영, "직접 입력(미등록 단지·주택)" 이면 완료 기록에만 남고 통계에서 제외 — 판정은 lib/types isOffBooks(주소가 등록 단지명으로 시작하는지) */
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { googleEnabled, updateReport } from '../lib/google';
import { today } from '../lib/format';
import { extrasPrice, isOffBooks, sizeLabels, type Apartment, type RecordData, type Request, type Team } from '../lib/types';
import { PhoneInput } from './RequestFields';
import { TeamPicker, useTechs } from './TeamPicker';

const MATERIALS = ['', '아연도강관', '동관', 'PB관', '모름'];
const numStr = (v: number | null | undefined) => v === null || v === undefined ? '' : String(v);
const toNum = (s: string) => { const t = s.trim(); if (!t) return null; const n = Number(t); return isNaN(n) ? NaN : n; };

export default function RecordEdit({ r, offBooks = false, onClose, onSaved }: { r: Request | null; offBooks?: boolean; onClose: () => void; onSaved: (msg: string) => Promise<void> | void }) {
  const isNew = !r;
  const rec = r?.record ?? null;
  const techs = useTechs();
  // 추가(38·39차): 단지를 등록 단지에서 고르거나(동·호 → 통계 반영) 직접 입력(미등록 단지·주택 → 통계 제외)
  const [apts, setApts] = useState<Apartment[] | null>(null);
  useEffect(() => { if (isNew) api.adminListApartments().then(setApts).catch(() => setApts([])); }, [isNew]);
  const [apt, setApt] = useState('');   // '' = 직접 입력
  const [dong, setDong] = useState('');
  const [ho, setHo] = useState('');
  const [addr, setAddr] = useState(r?.addr ?? '');   // 46차: 수정 때도 주소를 고칠 수 있음(잘못 입력한 채 완료한 건)
  const [phone, setPhone] = useState('');
  const [size, setSize] = useState('');   // 직접 입력: 평형 숫자 / 등록 단지: 평형·가격 라벨("25평형(300,000원)")
  const aptSizes = (apts ?? []).find(a => a.name === apt)?.sizes.flatMap(sizeLabels) ?? [];
  const newAddr = apt ? `${apt} ${dong}동 ${ho}호` : addr.replace(/\s+/g, ' ').trim();
  const newExtras = size ? '평형·가격: ' + (apt ? size : size + '평형') : '';
  // 통계 제외 여부: 추가 = 지금 적은 주소가 등록 단지인지, 수정 = 부모가 알려 줌
  const off = isNew ? isOffBooks({ source: 'manual', addr: newAddr }, (apts ?? []).map(a => a.name)) : offBooks;
  const base = r ? extrasPrice(r.extras) : extrasPrice(newExtras);
  const [date, setDate] = useState(r ? (rec?.work_date || (r.completed_at ?? r.updated_at).slice(0, 10)) : today());
  const [team, setTeam] = useState<Team>(r ? { lead: { id: r.assignee_id ?? null, name: r.assignee_name ?? rec?.worker_name ?? null }, sub: r.assignee2_id || r.assignee2_name ? { id: r.assignee2_id ?? null, name: r.assignee2_name ?? null } : null } : { lead: { id: null, name: null }, sub: null });
  const [price, setPrice] = useState(numStr(rec?.price));
  // 시공한 계통: 기록에 있으면 그대로, 옛 기록(systems 없음)은 탁도 값이 있는 계통
  const had = (k: 's' | 'h') => rec?.systems ? rec.systems.includes(k) : (k === 's' ? rec?.s_dirty ?? rec?.s_clean : rec?.h_dirty ?? rec?.h_clean) != null;
  const [sOn, setSOn] = useState(rec ? had('s') : true);
  const [hOn, setHOn] = useState(rec ? had('h') : false);
  const [v, setV] = useState({ s_dirty: numStr(rec?.s_dirty), s_clean: numStr(rec?.s_clean), h_dirty: numStr(rec?.h_dirty), h_clean: numStr(rec?.h_clean) });
  const [mat, setMat] = useState(rec?.pipe_material ?? '');
  const [year, setYear] = useState(numStr(rec?.completion_year));
  const [memo, setMemo] = useState(rec?.memo ?? '');
  const canGoogle = googleEnabled && !!r?.report_url;
  const [sync, setSync] = useState(canGoogle);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const setNum = (k: keyof typeof v, s: string) => setV({ ...v, [k]: s.replace(/[^\d.]/g, '') });

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null);
    const a = newAddr;
    if (isNew && apt && (!dong || !ho)) return setErr('동·호수를 입력하세요');
    if (isNew && !apt && a.length < 2) return setErr('주소를 입력하세요');
    const pd = phone.replace(/\D/g, '');
    if (isNew && pd && pd.length !== 11) return setErr('연락처 8자리를 모두 입력하세요 (비워 둘 수도 있습니다)');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setErr('시공일을 선택하세요');
    if (date > today()) return setErr('시공일은 오늘 이후일 수 없습니다');
    if (!sOn && !hOn) return setErr('수도·난방 중 시공한 계통을 하나 이상 켜 주세요');
    const n = { s_dirty: sOn ? toNum(v.s_dirty) : null, s_clean: sOn ? toNum(v.s_clean) : null, h_dirty: hOn ? toNum(v.h_dirty) : null, h_clean: hOn ? toNum(v.h_clean) : null };
    if (Object.values(n).some(x => x !== null && isNaN(x))) return setErr('탁도는 숫자로 입력하세요 (비우면 미측정)');
    const y = year.trim() ? Number(year) : null;
    if (y !== null && (!Number.isInteger(y) || y < 1950 || y > 2100)) return setErr('준공연도를 확인하세요 (예: 2004)');
    const p = price.trim() ? Number(price.replace(/\D/g, '')) : null;
    const lead = team.lead.name ? team.lead : null;
    if (r?.assignee_id && !lead) return setErr('정(대표) 기사를 선택하세요');
    const systems = [sOn ? 's' : '', hOn ? 'h' : ''].filter(Boolean) as ('s' | 'h')[];
    const next: RecordData = {
      work_date: date, completion_year: y, pipe_material: mat,
      worker_name: rec?.worker_name || lead?.name || '', worker_phone: rec?.worker_phone ?? '', client_phone: rec?.client_phone || (r ? r.phone : phone),
      ...n, systems, price: p, memo: memo.replace(/\s+/g, ' ').trim(), pdf_url: rec?.pdf_url ?? null,
    };
    if (!r) {   // 추가: 신청·리포트 없이 바로 완료 기록으로
      setBusy(true);
      try {
        await api.createDoneRecord({ name: '', phone, addr: a, wish: date, extras: newExtras }, next, lead ? { lead, sub: team.sub } : undefined);
        await onSaved(off ? '완료 기록을 추가했습니다 — 미등록 단지(현황·통계·기사 실적에서 제외)' : '완료 기록을 추가했습니다 — 등록 단지(현황·통계에 반영)');
      } catch (ex) { setErr('저장 실패: ' + (ex as Error).message); }
      finally { setBusy(false); }
      return;
    }
    const addrNew = addr.replace(/\s+/g, ' ').trim();   // 46차
    if (addrNew.length < 2) return setErr('주소를 입력하세요');
    const addrChanged = addrNew !== r.addr;
    const teamChanged = (lead?.id ?? null) !== (r.assignee_id ?? null) || (lead?.name ?? null) !== (r.assignee_name ?? null)
      || (team.sub?.id ?? null) !== (r.assignee2_id ?? null) || (team.sub?.name ?? null) !== (r.assignee2_name ?? null);
    setBusy(true);
    try {
      await api.updateRecord(r.id, next);
      // 정이 처음부터 비어 있던 옛 건(리포트 작성 기사만 있음)은 사용자가 팀을 건드리지 않으면 그대로 둠
      if (teamChanged && (lead?.id || r.assignee_id)) await api.updateRequest(r.id, { assignee_id: lead?.id ?? null, assignee_name: lead?.name ?? null, assignee2_id: team.sub?.id ?? null, assignee2_name: team.sub?.name ?? null });
      if (addrChanged) await api.updateRequest(r.id, { addr: addrNew });   // 46차: 주소 수정 → 현황·통계 단지 집계도 새 주소 기준
      let msg = addrChanged ? '완료 기록과 주소를 수정했습니다' : '완료 기록을 수정했습니다';
      if (sync && canGoogle) {
        try {
          const res = await updateReport(addrChanged ? { ...r, addr: addrNew } : r, next);   // 46차: 시트 행·PDF 주소도 새 주소로
          if (res.pdfUrl && res.pdfUrl !== next.pdf_url) await api.updateRecord(r.id, { ...next, pdf_url: res.pdfUrl });
          msg += ' · 구글 시트·PDF 도 갱신했습니다';
        } catch (ex) { msg = '앱 기록은 수정했습니다 — 구글 시트·PDF 반영 실패: ' + (ex as Error).message; }
      } else if (!canGoogle && googleEnabled) msg += ' (리포트 폴더가 없는 건이라 구글 시트는 그대로)';
      await onSaved(msg);
    } catch (ex) { setErr('저장 실패: ' + (ex as Error).message); }
    finally { setBusy(false); }
  }

  const sysBox = (k: 's' | 'h', label: string, on: boolean, setOn: (b: boolean) => void) => (
    <div className={'recsys' + (on ? ' on' : '')}>
      <label className="recsys-h"><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} aria-label={label + ' 시공함'} /><b>{label}</b><small>{on ? '시공함' : '시공 안 함'}</small></label>
      {on && <div className="two">
        <div><label>세정 전 NTU</label><input inputMode="decimal" value={v[(k + '_dirty') as keyof typeof v]} onChange={e => setNum((k + '_dirty') as keyof typeof v, e.target.value)} placeholder="미측정" aria-label={label + ' 세정 전 탁도'} /></div>
        <div><label>세정 후 NTU</label><input inputMode="decimal" value={v[(k + '_clean') as keyof typeof v]} onChange={e => setNum((k + '_clean') as keyof typeof v, e.target.value)} placeholder="미측정" aria-label={label + ' 세정 후 탁도'} /></div>
      </div>}
    </div>
  );

  return (
    <div className="modal recedit-modal" onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }} onKeyDown={e => { if (e.key === 'Escape' && !busy) onClose(); }}>
      <form className={'sheet recedit' + (isNew ? ' new' : '')} role="dialog" aria-modal="true" aria-label={isNew ? '완료 기록 추가' : '완료 기록 수정'} onSubmit={submit} noValidate>
        <div className="recedit-head"><b>{isNew ? '완료 기록 추가' : '완료 기록 수정'}{off ? <span className="ptag">미등록 단지 · 통계 제외</span> : isNew && <span className="ptag on">등록 단지 · 통계 반영</span>}</b>
          <small>{r ? (r.addr === addr.replace(/\s+/g, ' ').trim() ? r.addr : <>{r.addr} → <b>{addr.replace(/\s+/g, ' ').trim() || '(비어 있음)'}</b></>) : '등록된 단지의 기록은 현황·통계에 반영되고, 등록되지 않은 단지·주택(직접 입력)은 완료 기록에만 저장됩니다. 구글 시트·리포트는 만들지 않습니다.'}</small></div>
        {isNew && <>
          <div style={{ marginBottom: 10 }}><label>단지</label>
            <select value={apt} onChange={e => { setApt(e.target.value); setSize(''); }} aria-label="단지">
              <option value="">직접 입력 (미등록 단지·주택 — 통계 제외)</option>
              {(apts ?? []).map(a => <option key={a.id} value={a.name}>{a.name} (등록 단지 — 통계 반영)</option>)}
            </select></div>
          {apt
            ? <div className="two" style={{ marginBottom: 10 }}>
                <div><label>동</label><input inputMode="numeric" value={dong} onChange={e => setDong(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="예: 103" aria-label="동" /></div>
                <div><label>호</label><input inputMode="numeric" value={ho} onChange={e => setHo(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="예: 804" aria-label="호" /></div>
              </div>
            : <div style={{ marginBottom: 10 }}><label>주소</label><input value={addr} onChange={e => setAddr(e.target.value)} maxLength={120} placeholder="예: OO아파트 101동 1001호 / OO빌라 302호" aria-label="주소" autoFocus /></div>}
          <div className="two" style={{ marginBottom: 10 }}>
            <div><label>연락처 <span style={{ fontWeight: 400 }}>(선택)</span></label><PhoneInput value={phone} onChange={setPhone} aria-label="연락처" /></div>
            {apt
              ? <div><label>평형·가격 <span style={{ fontWeight: 400 }}>(선택)</span></label><select value={size} onChange={e => setSize(e.target.value)} aria-label="평형·가격"><option value="">선택 안 함</option>{aptSizes.map(l => <option key={l} value={l}>{l}</option>)}</select></div>
              : <div><label>평형 <span style={{ fontWeight: 400 }}>(선택)</span></label><input inputMode="numeric" value={size} onChange={e => setSize(e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="예: 34" aria-label="평형" /></div>}
          </div>
        </>}
        {!isNew && <div style={{ marginBottom: 10 }}><label>주소 <span style={{ fontWeight: 400 }}>(잘못 입력했으면 여기서 수정)</span></label>
          <input value={addr} onChange={e => setAddr(e.target.value)} maxLength={120} placeholder="예: OO아파트 101동 1001호" aria-label="주소" />
          <div className="note" style={{ margin: '4px 0 0' }}>등록 단지명으로 시작해야(예: "인덕원센트럴자이아파트 103동 804호") 현황·통계에 그 단지 건으로 잡힙니다. 구글 시트·PDF 갱신을 켜면 리포트 주소도 바뀝니다.</div></div>}
        <div className="two">
          <div><label>시공일</label><input type="date" value={date} max={today()} onChange={e => setDate(e.target.value)} aria-label="시공일" /></div>
          <div><label>받은 금액 (원)</label><input inputMode="numeric" value={price ? Number(price.replace(/\D/g, '')).toLocaleString('ko-KR') : ''} onChange={e => setPrice(e.target.value.replace(/\D/g, ''))} placeholder={base ? `${base.toLocaleString('ko-KR')} (평형 가격)` : '미입력'} aria-label="받은 금액" /></div>
        </div>
        {off
          ? <p className="note" style={{ margin: '4px 0 10px', fontWeight: 500 }}>미등록 단지 건의 받은 금액은 기록용입니다 — 회사 매출·통계에는 더해지지 않습니다.</p>
          : <p className="note" style={{ margin: '4px 0 10px', fontWeight: 500 }}>받은 금액을 비우면 평형 가격{base ? `(${base.toLocaleString('ko-KR')}원)` : ''}으로 매출을 집계합니다.</p>}
        <TeamPicker techs={techs} team={team} onChange={setTeam} leadLabel={isNew ? '정 (시공 기사, 선택)' : '정 (대표 기사)'} subLabel={isNew ? '부 (동행, 선택)' : '부 (동행 기사)'} />
        <div className="recsys-wrap">{sysBox('s', '수도', sOn, setSOn)}{sysBox('h', '난방', hOn, setHOn)}</div>
        <div className="two">
          <div><label>배관 재질</label><select value={mat} onChange={e => setMat(e.target.value)} aria-label="배관 재질">{(MATERIALS.includes(mat) ? MATERIALS : [mat, ...MATERIALS]).map(m => <option key={m} value={m}>{m || '선택 안 함'}</option>)}</select></div>
          <div><label>준공연도</label><input inputMode="numeric" value={year} onChange={e => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="예: 2004" aria-label="준공연도" /></div>
        </div>
        <div style={{ marginTop: 10 }}><label>비고</label><input value={memo} onChange={e => setMemo(e.target.value)} maxLength={300} placeholder="특이사항 · 할인 내용" aria-label="비고" /></div>
        {googleEnabled && !isNew && (
          <label className={'keep recsync' + (canGoogle ? '' : ' off')}>
            <input type="checkbox" checked={sync && canGoogle} disabled={!canGoogle} onChange={e => setSync(e.target.checked)} aria-label="구글 시트·PDF 도 갱신" />
            <span>구글 시공 기록 시트·리포트 PDF 도 갱신<small>{canGoogle ? ' — PDF 를 다시 만들어 10~20초 걸립니다(사진은 그대로)' : ' — 리포트 폴더가 없는 건이라 앱 기록만 수정됩니다'}</small></span>
          </label>
        )}
        {err && <div className="err" role="alert">{err}</div>}
        <div className="row" style={{ marginTop: 12 }}>
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>취소</button>
          <button type="submit" className="btn" disabled={busy}>{busy ? (sync && canGoogle ? '저장 중… (구글 갱신)' : '저장 중…') : isNew ? '기록 추가' : '저장'}</button>
        </div>
      </form>
    </div>
  );
}
