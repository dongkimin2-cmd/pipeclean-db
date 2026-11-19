/** 신청 추가/수정 폼 — 고객 신청 페이지와 같은 입력 칸(RequestFields) + 상태·담당·메모. 신청 목록(관리자)과 내 일정(48차: 기사·관리자)이 같이 씀.
 *  48차: Requests.tsx 에서 분리. 기사도 자기 일정의 세부(주소·연락처·평형·일정·메모·상태·정부 기사)를 전부 고칠 수 있음(서버 RLS: 자기 건만)
 *  52차: 기사도 수동 추가 가능 — 기사가 추가할 때는 정이 본인으로 미리 채워지고, 본인이 정 또는 부에 들어가야 저장됨(서버 RLS v28 · 자기 건만 보이므로). 상태는 접수완료로 고정(신규로 두면 관리자 목록으로만 가고 본인에게 안 보임) */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import RequestFields, { DateStrip, EMPTY_FIELDS, MEMO_MAX, PhoneInput, TIMES, parseRequest, toInput, useSlotStatus, validateFields, type ReqFields } from './RequestFields';
import { TeamPicker, useTechs } from './TeamPicker';
import { useVacations } from './Vacations';
import { fmtWish } from '../lib/format';
import { techOff, type ReqStatus, type Request, type RequestInput, type SlotStatus, type Team } from '../lib/types';
import { useUi } from '../lib/ui';
import { useMe } from '../lib/auth';

/** 추가 폼 미리 채움 — 격자 빈 칸에서 열면 그 날짜·시간대 */
export interface NewPreset { date?: string; time?: string }
export function RequestForm({ target, onClose, onSaved }: { target: Request | NewPreset; onClose: () => void; onSaved: (id: string) => void }) {
  const isNew = !('id' in target);
  const r = isNew ? null : target as Request;
  const preset = isNew ? target as NewPreset : {};
  const { toast } = useUi();
  const me = useMe();
  const techMode = me.role !== 'admin';   // 52차: 기사 화면의 추가/수정
  const techs = useTechs();
  const [f, setF] = useState<ReqFields>(r ? parseRequest(r) : { ...EMPTY_FIELDS, date: preset.date ?? '', time: preset.time ?? '' });
  // 옛 형식(단지명+동·호수로 안 읽히는 주소)이거나 등록 단지가 아닌 주소 → "직접 입력" 모드로 연다 (28차)
  const legacy = !!r && (!f.dong || !f.ho) && !!r.addr;
  // 29차: 새로 추가할 때는 "직접 입력"(모든 칸 수동) 이 기본, 등록 단지 건을 수정할 때만 "등록 단지" 로 열림
  const [mode, setMode] = useState<'list' | 'direct'>(isNew || legacy ? 'direct' : 'list');
  const [d, setD] = useState<DirectFields>(r ? parseDirect(r) : { addr: '', phone: '', size: '', date: preset.date ?? '', time: preset.time ?? '', memo: '' });
  const formRef = useRef<HTMLFormElement>(null);
  // 격자 칸에서 열린 폼은 화면 위쪽에 있으므로 폼으로 스크롤
  useEffect(() => { formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, []);   // 29차: 폼이 누른 자리 근처에 열리므로 화면 밖이면 살짝만 끌어옴
  const [status, setStatus] = useState<ReqStatus>(r?.status ?? (techMode ? '접수완료' : '신규'));
  // 28차: 담당 기사 정·부 — 둘 다 선택(혼자 출동도 있음). 정을 고르면 신규 → 접수완료. 52차: 기사가 새로 추가하면 정 = 본인
  const [team, setTeam] = useState<Team>(isNew && techMode
    ? { lead: { id: me.id, name: me.name }, sub: null }
    : { lead: { id: r?.assignee_id ?? null, name: r?.assignee_name ?? null }, sub: r?.assignee2_id ? { id: r.assignee2_id, name: r.assignee2_name ?? null } : null });
  const meIn = team.lead.id === me.id || team.sub?.id === me.id;
  const [busy, setBusy] = useState(false);
  const slot = useSlotStatus(mode === 'list' ? f.date : d.date, mode === 'list' ? f.apt : '');
  const vac = useVacations();   // 32차: 고른 날짜에 휴가인 기사는 팀 선택에 "휴가" 표시
  const pickDay = mode === 'list' ? f.date : d.date;
  const pickTime = mode === 'list' ? f.time : d.time;
  const offIds = new Set(techs.filter(t => pickDay && techOff(vac.list, vac.offs, t.id, pickDay, pickTime || undefined)).map(t => t.id));   // 47차: 요일 휴무(그 시간대)도

  async function submit(e: FormEvent) {
    e.preventDefault();
    let input: RequestInput;
    if (mode === 'list') { const v = validateFields(f); if (v) return toast(v); input = toInput(f, { keepExtras: r?.extras }); }
    else { const v = validateDirect(d); if (v) return toast(v); input = toDirectInput(d, r?.extras); }
    const lead = team.lead.id ? team.lead : null;
    if (techMode && !lead) return toast('담당 기사 정을 지정하세요 — 기사가 추가하는 신청은 본인이 정 또는 부로 들어가야 합니다');
    if (techMode && !meIn) return toast('기사는 본인이 정 또는 부로 들어간 신청만 추가·수정할 수 있습니다');
    const st: ReqStatus = status === '신규' && lead ? '접수완료' : status;
    const assign = st === '신규' || !lead
      ? { assignee_id: null, assignee_name: null, assignee2_id: null, assignee2_name: null }
      : { assignee_id: lead.id, assignee_name: lead.name, assignee2_id: team.sub?.id ?? null, assignee2_name: team.sub?.name ?? null };
    setBusy(true);
    try {
      let id = r?.id ?? '';
      if (isNew) id = (await api.createRequest(input, st === '신규' ? undefined : { status: st, ...assign })).id;   // 52차: 한 번의 insert 로(기사는 자기 건만 보여 insert 뒤 update 가 안 됨)
      else await api.updateRequest(r!.id, { ...input, status: st, ...assign });
      toast(isNew ? (st === '접수완료' ? (techMode ? '신청이 추가되어 내 일정에 들어갔습니다' : `신청이 추가되고 ${lead!.name} 기사에게 배정되었습니다`) : '신청이 추가되었습니다') : '수정되었습니다'); onSaved(id);
    } catch (ex) { toast('실패: ' + (ex as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <form className="card narrow" onSubmit={submit} noValidate ref={formRef}>
      <h3>{isNew ? '신청 수동 추가' : '신청 수정'}{isNew && preset.date && <small className="preset"> — {fmtWish(preset.date)} {preset.time}</small>}</h3>
      <div className="modetabs" role="tablist" aria-label="입력 방식">
        <button type="button" role="tab" aria-selected={mode === 'list'} className={mode === 'list' ? 'on' : ''} onClick={() => setMode('list')}>등록 단지</button>
        <button type="button" role="tab" aria-selected={mode === 'direct'} className={mode === 'direct' ? 'on' : ''} onClick={() => setMode('direct')}>직접 입력 (미등록 단지·주택)</button>
      </div>
      {legacy && mode === 'list' && <div className="warn">기존 주소 "{r!.addr}" 는 동·호수 형식으로 읽지 못했습니다. "직접 입력" 으로 그대로 두거나 아래에 다시 입력하세요.</div>}
      {mode === 'list'
        ? <RequestFields f={f} setF={setF} status={slot.status} statusBusy={slot.busy} enforce={false} autoFocus={isNew} />
        : <><DirectInput d={d} setD={setD} status={slot.status} /><p className="note offnote" style={{ margin: '-4px 0 10px' }}>등록되지 않은 단지·주택으로 추가한 건은 현황·통계·기사 실적에 들어가지 않습니다(등록 단지명으로 시작하는 주소는 반영).</p></>}
      <div className="two" style={{ marginBottom: 10 }}>
        <div><label>상태</label><select value={status} onChange={e => setStatus(e.target.value as ReqStatus)} aria-label="상태">{!techMode && <option>신규</option>}<option>접수완료</option><option>출동중</option></select></div>
        <div className="note" style={{ alignSelf: 'end', margin: 0 }}>{techMode ? '' : team.lead.id ? (status === '신규' ? '정 기사를 지정하면 저장 때 접수완료로 바뀝니다' : '') : '기사를 지정하지 않으면 신청 목록에 신규로 남습니다'}</div>
      </div>
      <TeamPicker techs={techs} team={team} onChange={setTeam} leadLabel={techMode ? '담당 기사 정' : '담당 기사 정 (선택)'} subLabel="부 (동행, 선택)" offIds={offIds} />
      {techMode && <p className={'note' + (meIn ? '' : ' warn techself')} style={{ margin: '6px 0 0' }}>{meIn ? `${isNew ? '추가한' : '이'} 신청은 내 일정에 들어갑니다 (정 또는 부에 내가 있어야 함)` : '기사는 본인이 정 또는 부로 들어간 신청만 저장할 수 있습니다 — 정 또는 부에 나를 넣어 주세요'}</p>}
      <div className="acts" style={{ marginTop: 12 }}><button className="btn sm ghost" type="button" onClick={onClose}>취소</button><button className="btn sm" type="submit" disabled={busy}>저장</button></div>
    </form>
  );
}

/* ---- 직접 입력(28차): 등록되지 않은 단지·주택 — 주소·연락처 자유 입력, 평형·가격은 글자 그대로(선택), 시간은 미정 가능 ---- */
interface DirectFields { addr: string; phone: string; size: string; date: string; time: string; memo: string }
function parseDirect(r: Request): DirectFields {
  const w = /^(\d{4}-\d{2}-\d{2})(?:\s+(\S+))?/.exec(r.wish);
  const sz = /평형·가격:\s*([^·]+)/.exec(r.extras); const mm = /메모:\s*(.+)$/.exec(r.extras);
  return { addr: r.addr, phone: r.phone, size: sz ? sz[1].trim() : '', date: w ? w[1] : '', time: w?.[2] ?? '', memo: mm ? mm[1].trim() : '' };
}
function validateDirect(d: DirectFields): string | null {
  if (d.addr.trim().length < 2) return '주소를 입력하세요 (예: 평촌동 123-4 단독주택, OO빌라 201호)';
  const digits = d.phone.replace(/\D/g, '');
  if (digits.length !== 11 || !/^010/.test(digits)) return '연락처 8자리를 모두 입력하세요 (010-0000-0000)';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return '시공 날짜를 선택하세요';
  return null;
}
function toDirectInput(d: DirectFields, keepExtras?: string): RequestInput {
  const parts: string[] = [];
  const size = d.size.replace(/\s+/g, ' ').trim(); if (size) parts.push('평형·가격: ' + size);
  (keepExtras ?? '').split(' · ').map(s => s.trim()).filter(s => s && !/^(평형·가격|메모):/.test(s)).forEach(s => parts.push(s));
  const memo = d.memo.replace(/\s+/g, ' ').trim().slice(0, MEMO_MAX); if (memo) parts.push('메모: ' + memo);
  return { name: '', phone: d.phone, addr: d.addr.replace(/\s+/g, ' ').trim(), wish: d.time ? `${d.date} ${d.time}` : d.date, extras: parts.join(' · ') };
}
function DirectInput({ d, setD, status }: { d: DirectFields; setD: (d: DirectFields) => void; status: SlotStatus | null }) {
  const set = (k: keyof DirectFields, v: string) => setD({ ...d, [k]: v });
  return (
    <div className="direct">
      <div className="field"><label>주소 <span className="req-mark">*</span></label>
        <input value={d.addr} onChange={e => set('addr', e.target.value)} placeholder="예: 안양시 동안구 평촌동 123-4 OO빌라 201호" aria-label="주소 직접 입력" autoFocus /></div>
      <div className="field"><label>연락처 <span className="req-mark">*</span></label><PhoneInput value={d.phone} onChange={v => set('phone', v)} /></div>
      <div className="field"><label>평형·가격 <span style={{ fontWeight: 400 }}>(선택, 글자 그대로 저장)</span></label>
        <input value={d.size} onChange={e => set('size', e.target.value)} placeholder="예: 32평형 수도+난방배관(380,000원)" aria-label="평형·가격 직접 입력" /></div>
      <div className="field"><label>시공 날짜 <span className="req-mark">*</span></label>
        <DateStrip value={d.date} onChange={v => set('date', v)} enforce={false} />
        <input type="date" value={d.date} onChange={e => set('date', e.target.value)} aria-label="시공 날짜 직접 입력" style={{ marginTop: 6 }} />
        {status?.closed && <div className="slot-closed">{status.closed} — 관리자는 그대로 저장할 수 있습니다</div>}</div>
      <fieldset className="field opts"><legend>시간대 <span style={{ fontWeight: 400 }}>(선택)</span></legend>
        <div className="optgrid">
          {['', ...TIMES].map(t => <label key={t || 'none'} className={'opt' + (d.time === t ? ' on' : '')}><input type="radio" name="dtime" value={t} checked={d.time === t} onChange={() => set('time', t)} />{t || '시간 미정'}</label>)}
        </div></fieldset>
      <div className="field"><label>메모 <span style={{ fontWeight: 400 }}>(선택)</span></label>
        <textarea value={d.memo} onChange={e => set('memo', e.target.value)} maxLength={MEMO_MAX} rows={2} placeholder="특이사항" aria-label="메모 직접 입력" /></div>
    </div>
  );
}
