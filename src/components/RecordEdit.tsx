/** 완료 기록 수정 (36차, 관리자) — 완료 기록 탭의 "수정" 버튼으로 여는 창.
 *  고칠 수 있는 것: 시공일 · 출동 팀(정·부) · 받은 금액 · 계통별 탁도(세정 전·후) · 배관 재질 · 준공연도 · 비고.
 *  저장 순서: ① 앱 기록(requests.record, 정·부) → ② (선택) 구글 시공 기록 시트 행 갱신 + 리포트 PDF 재생성(lib/google.updateReport, 사진은 폴더의 기존 사진 그대로).
 *  ②가 실패해도 ①은 남고 안내만 띄움 — 현황·완료 기록 수치는 앱 기록 기준 */
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { googleEnabled, updateReport } from '../lib/google';
import { today } from '../lib/format';
import { extrasPrice, type RecordData, type Request, type Team } from '../lib/types';
import { TeamPicker, useTechs } from './TeamPicker';

const MATERIALS = ['', '아연도강관', '동관', 'PB관', '모름'];
const numStr = (v: number | null | undefined) => v === null || v === undefined ? '' : String(v);
const toNum = (s: string) => { const t = s.trim(); if (!t) return null; const n = Number(t); return isNaN(n) ? NaN : n; };

export default function RecordEdit({ r, onClose, onSaved }: { r: Request; onClose: () => void; onSaved: (msg: string) => Promise<void> | void }) {
  const rec = r.record;
  const techs = useTechs();
  const base = extrasPrice(r.extras);
  const [date, setDate] = useState(rec?.work_date || (r.completed_at ?? r.updated_at).slice(0, 10));
  const [team, setTeam] = useState<Team>({ lead: { id: r.assignee_id ?? null, name: r.assignee_name ?? rec?.worker_name ?? null }, sub: r.assignee2_id || r.assignee2_name ? { id: r.assignee2_id ?? null, name: r.assignee2_name ?? null } : null });
  const [price, setPrice] = useState(numStr(rec?.price));
  // 시공한 계통: 기록에 있으면 그대로, 옛 기록(systems 없음)은 탁도 값이 있는 계통
  const had = (k: 's' | 'h') => rec?.systems ? rec.systems.includes(k) : (k === 's' ? rec?.s_dirty ?? rec?.s_clean : rec?.h_dirty ?? rec?.h_clean) != null;
  const [sOn, setSOn] = useState(rec ? had('s') : true);
  const [hOn, setHOn] = useState(rec ? had('h') : false);
  const [v, setV] = useState({ s_dirty: numStr(rec?.s_dirty), s_clean: numStr(rec?.s_clean), h_dirty: numStr(rec?.h_dirty), h_clean: numStr(rec?.h_clean) });
  const [mat, setMat] = useState(rec?.pipe_material ?? '');
  const [year, setYear] = useState(numStr(rec?.completion_year));
  const [memo, setMemo] = useState(rec?.memo ?? '');
  const canGoogle = googleEnabled && !!r.report_url;
  const [sync, setSync] = useState(canGoogle);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const setNum = (k: keyof typeof v, s: string) => setV({ ...v, [k]: s.replace(/[^\d.]/g, '') });

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setErr('시공일을 선택하세요');
    if (date > today()) return setErr('시공일은 오늘 이후일 수 없습니다');
    if (!sOn && !hOn) return setErr('수도·난방 중 시공한 계통을 하나 이상 켜 주세요');
    const n = { s_dirty: sOn ? toNum(v.s_dirty) : null, s_clean: sOn ? toNum(v.s_clean) : null, h_dirty: hOn ? toNum(v.h_dirty) : null, h_clean: hOn ? toNum(v.h_clean) : null };
    if (Object.values(n).some(x => x !== null && isNaN(x))) return setErr('탁도는 숫자로 입력하세요 (비우면 미측정)');
    const y = year.trim() ? Number(year) : null;
    if (y !== null && (!Number.isInteger(y) || y < 1950 || y > 2100)) return setErr('준공연도를 확인하세요 (예: 2004)');
    const p = price.trim() ? Number(price.replace(/\D/g, '')) : null;
    const lead = team.lead.name ? team.lead : null;
    if (r.assignee_id && !lead) return setErr('정(대표) 기사를 선택하세요');
    const systems = [sOn ? 's' : '', hOn ? 'h' : ''].filter(Boolean) as ('s' | 'h')[];
    const next: RecordData = {
      work_date: date, completion_year: y, pipe_material: mat,
      worker_name: rec?.worker_name || lead?.name || '', worker_phone: rec?.worker_phone ?? '', client_phone: rec?.client_phone || r.phone,
      ...n, systems, price: p, memo: memo.replace(/\s+/g, ' ').trim(), pdf_url: rec?.pdf_url ?? null,
    };
    const teamChanged = (lead?.id ?? null) !== (r.assignee_id ?? null) || (lead?.name ?? null) !== (r.assignee_name ?? null)
      || (team.sub?.id ?? null) !== (r.assignee2_id ?? null) || (team.sub?.name ?? null) !== (r.assignee2_name ?? null);
    setBusy(true);
    try {
      await api.updateRecord(r.id, next);
      // 정이 처음부터 비어 있던 옛 건(리포트 작성 기사만 있음)은 사용자가 팀을 건드리지 않으면 그대로 둠
      if (teamChanged && (lead?.id || r.assignee_id)) await api.updateRequest(r.id, { assignee_id: lead?.id ?? null, assignee_name: lead?.name ?? null, assignee2_id: team.sub?.id ?? null, assignee2_name: team.sub?.name ?? null });
      let msg = '완료 기록을 수정했습니다';
      if (sync && canGoogle) {
        try {
          const res = await updateReport(r, next);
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
      <form className="sheet recedit" role="dialog" aria-modal="true" aria-label="완료 기록 수정" onSubmit={submit} noValidate>
        <div className="recedit-head"><b>완료 기록 수정</b><small>{r.addr}</small></div>
        <div className="two">
          <div><label>시공일</label><input type="date" value={date} max={today()} onChange={e => setDate(e.target.value)} aria-label="시공일" /></div>
          <div><label>받은 금액 (원)</label><input inputMode="numeric" value={price ? Number(price.replace(/\D/g, '')).toLocaleString('ko-KR') : ''} onChange={e => setPrice(e.target.value.replace(/\D/g, ''))} placeholder={base ? `${base.toLocaleString('ko-KR')} (평형 가격)` : '미입력'} aria-label="받은 금액" /></div>
        </div>
        <p className="note" style={{ margin: '4px 0 10px', fontWeight: 500 }}>받은 금액을 비우면 신청의 평형 가격{base ? `(${base.toLocaleString('ko-KR')}원)` : ''}으로 매출을 집계합니다.</p>
        <TeamPicker techs={techs} team={team} onChange={setTeam} leadLabel="정 (대표 기사)" subLabel="부 (동행 기사)" />
        <div className="recsys-wrap">{sysBox('s', '수도', sOn, setSOn)}{sysBox('h', '난방', hOn, setHOn)}</div>
        <div className="two">
          <div><label>배관 재질</label><select value={mat} onChange={e => setMat(e.target.value)} aria-label="배관 재질">{(MATERIALS.includes(mat) ? MATERIALS : [mat, ...MATERIALS]).map(m => <option key={m} value={m}>{m || '선택 안 함'}</option>)}</select></div>
          <div><label>준공연도</label><input inputMode="numeric" value={year} onChange={e => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="예: 2004" aria-label="준공연도" /></div>
        </div>
        <div style={{ marginTop: 10 }}><label>비고</label><input value={memo} onChange={e => setMemo(e.target.value)} maxLength={300} placeholder="특이사항 · 할인 내용" aria-label="비고" /></div>
        {googleEnabled && (
          <label className={'keep recsync' + (canGoogle ? '' : ' off')}>
            <input type="checkbox" checked={sync && canGoogle} disabled={!canGoogle} onChange={e => setSync(e.target.checked)} aria-label="구글 시트·PDF 도 갱신" />
            <span>구글 시공 기록 시트·리포트 PDF 도 갱신<small>{canGoogle ? ' — PDF 를 다시 만들어 10~20초 걸립니다(사진은 그대로)' : ' — 리포트 폴더가 없는 건이라 앱 기록만 수정됩니다'}</small></span>
          </label>
        )}
        {err && <div className="err" role="alert">{err}</div>}
        <div className="row" style={{ marginTop: 12 }}>
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>취소</button>
          <button type="submit" className="btn" disabled={busy}>{busy ? (sync && canGoogle ? '저장 중… (구글 갱신)' : '저장 중…') : '저장'}</button>
        </div>
      </form>
    </div>
  );
}
