/** 기사 휴가 (v19, 32차) — 휴가 기간 입력·삭제. 기사 본인은 "내 정보", 관리자는 "기사 관리" 에서 같은 편집기를 씀.
 *  단지의 담당 기사 중 그 날 출동 가능한 사람이 2명 미만이면 그 단지는 그 날 신청 페이지에서 접수 불가(서버 apt_short_staffed) */
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { dow, today } from '../lib/format';
import { useRequests } from '../lib/data';
import { onVacation, shortStaffed, type Apartment, type Vacation } from '../lib/types';
import { useUi } from '../lib/ui';
import { useTechs } from './TeamPicker';

const pad = (n: number) => String(n).padStart(2, '0');
const addDay = (ymd: string, n: number) => { const d = new Date(ymd + 'T00:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const isWeekend = (ymd: string) => { const w = new Date(ymd + 'T00:00:00').getDay(); return w === 0 || w === 6; };
/** "2026-10-12" → "10/12(월)" (올해가 아니면 앞에 연도) */
export const mdw = (ymd: string) => (ymd.slice(0, 4) === today().slice(0, 4) ? '' : ymd.slice(0, 4) + '.') + `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}(${dow(ymd)})`;
/** 휴가 기간 표시 "10/12(월) ~ 10/14(수)" (하루면 하나만) */
export const fmtRange = (v: { start_day: string; end_day: string }) => v.start_day === v.end_day ? mdw(v.start_day) : `${mdw(v.start_day)} ~ ${mdw(v.end_day)}`;
/** 기간의 날짜 목록 */
export const daysOf = (start: string, end: string) => { const out: string[] = []; for (let d = start; d <= end && out.length < 400; d = addDay(d, 1)) out.push(d); return out; };
const MAX_DAYS = 60;

/** 휴가 목록(승인 사용자 전체 읽기). 못 받으면 빈 목록(v19 SQL 실행 전에도 화면은 뜸) */
export function useVacations() {
  const [list, setList] = useState<Vacation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = () => api.listVacations().then(l => { setList(l); setError(null); }).catch(e => { setList([]); setError((e as Error).message); });
  useEffect(() => { reload(); }, []);
  return { list: list ?? [], loaded: list !== null, error, reload };
}

/** 단지 목록(담당 기사 tech_ids 포함) — 승인 사용자 읽기. 못 받으면 빈 목록 */
export function useAptStaff() {
  const [apts, setApts] = useState<Apartment[]>([]);
  useEffect(() => { api.adminListApartments().then(setApts).catch(() => setApts([])); }, []);
  return apts;
}

/** 휴가 때문에 접수가 막히는 (단지, 날짜) — 기간 안의 평일만. vs = 전체 휴가, activeIds = 승인된 계정 */
export function blockedBy(apts: Apartment[], vs: Vacation[], activeIds: Set<string>, start: string, end: string, techId?: string) {
  const out: { apt: string; days: string[] }[] = [];
  for (const a of apts) {
    if (!a.active || (techId && !a.tech_ids.includes(techId))) continue;
    const days = daysOf(start, end).filter(d => !isWeekend(d) && shortStaffed(a.tech_ids, d, vs, activeIds));
    if (days.length) out.push({ apt: a.name, days });
  }
  return out;
}
/** 날짜 묶음을 짧게: 이어진 날은 "10/12(월)~10/14(수)", 떨어진 날은 쉼표 */
export function fmtDays(days: string[]) {
  const runs: [string, string][] = [];
  for (const d of days) { const last = runs[runs.length - 1]; if (last && (addDay(last[1], 1) === d || (dow(last[1]) === '금' && addDay(last[1], 3) === d))) last[1] = d; else runs.push([d, d]); }
  return runs.map(([a, b]) => a === b ? mdw(a) : `${mdw(a)}~${mdw(b)}`).join(', ');
}

/** 한 기사의 휴가 편집기 — 다가오는 휴가 목록 + 추가 폼. vacations = 전체 휴가(영향 계산용), onChanged = 저장·삭제 뒤 다시 읽기 */
export function VacationEditor({ techId, techName, vacations, onChanged, mine = false }: {
  techId: string; techName: string; vacations: Vacation[]; onChanged: () => Promise<unknown> | void; mine?: boolean;
}) {
  const { toast, confirm } = useUi();
  const { requests } = useRequests();
  const techs = useTechs();
  const apts = useAptStaff();
  const t0 = today();
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const active = new Set(techs.map(t => t.id));
  const list = vacations.filter(v => v.tech_id === techId && v.end_day >= t0).sort((a, b) => a.start_day.localeCompare(b.start_day));
  const who = mine ? '내' : techName + ' 기사';
  /** 이 기사가 담당하는 단지 가운데, 이 기간에 접수가 막히는 날 */
  const impact = (vs: Vacation[], s: string, e: string) => blockedBy(apts, vs, active, s < t0 ? t0 : s, e, techId);
  const impactText = (b: { apt: string; days: string[] }[]) => b.map(x => `${x.apt} ${fmtDays(x.days)}`).join(' · ');

  async function add(ev: FormEvent) {
    ev.preventDefault();
    const s = start, e = end || start;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return toast('휴가 시작일을 선택하세요');
    if (s < t0) return toast('오늘 이후 날짜만 입력할 수 있습니다');
    if (e < s) return toast('종료일이 시작일보다 빠릅니다');
    if (daysOf(s, e).length > MAX_DAYS) return toast(`한 번에 ${MAX_DAYS}일까지 입력할 수 있습니다`);
    if (list.some(v => v.start_day <= e && s <= v.end_day)) return toast('이미 등록된 휴가와 날짜가 겹칩니다 — 기존 휴가를 삭제하고 다시 입력하세요');
    // 그 기간에 이미 배정된 일정(접수완료·출동중)이 있으면 확인
    const jobs = requests.filter(r => (r.status === '접수완료' || r.status === '출동중') && (r.assignee_id === techId || r.assignee2_id === techId) && r.wish.slice(0, 10) >= s && r.wish.slice(0, 10) <= e);
    if (jobs.length && !await confirm(`그 기간에 ${mine ? '내게' : techName + ' 기사에게'} 배정된 일정이 ${jobs.length}건 있습니다 (${jobs.slice(0, 3).map(r => `${mdw(r.wish.slice(0, 10))} ${r.addr.replace(/^.*?(\d+동)/, '$1')}`).join(', ')}${jobs.length > 3 ? ' 외' : ''}).\n일정은 그대로 두고 휴가만 등록할까요?`, '등록')) return;
    const next = [...vacations, { id: 'new', tech_id: techId, start_day: s, end_day: e, note: '', created_at: '' }];
    const blocked = impact(next, s, e);
    if (blocked.length && !await confirm(`이 휴가를 등록하면 출동 가능한 기사가 모자라 신청 페이지 접수가 막힙니다.\n${impactText(blocked)}\n(이미 잡힌 신청은 그대로 남습니다) 등록할까요?`, '등록')) return;
    setBusy(true);
    try {
      await api.addVacation({ tech_id: techId, start_day: s, end_day: e, note: note.trim().slice(0, 40) });
      setStart(''); setEnd(''); setNote('');
      toast(`${who} 휴가를 등록했습니다 — ${fmtRange({ start_day: s, end_day: e })}${blocked.length ? ' · 접수 불가: ' + impactText(blocked) : ''}`);
      await onChanged();
    } catch (ex) { toast('실패: ' + (ex as Error).message); }
    finally { setBusy(false); }
  }
  async function remove(v: Vacation) {
    if (!await confirm(`${who} 휴가 ${fmtRange(v)} 를 삭제할까요?`, '삭제')) return;
    try { await api.removeVacation(v.id); toast('휴가를 삭제했습니다'); await onChanged(); }
    catch (ex) { toast('실패: ' + (ex as Error).message); }
  }

  return (
    <div className="vacedit" data-tech={techId}>
      <form className="vacform" onSubmit={add} noValidate>
        <label><span>시작일</span><input type="date" value={start} min={t0} onChange={e => { setStart(e.target.value); if (end && end < e.target.value) setEnd(''); }} aria-label="휴가 시작일" /></label>
        <label><span>종료일 <em>(하루면 비움)</em></span><input type="date" value={end} min={start || t0} onChange={e => setEnd(e.target.value)} aria-label="휴가 종료일" /></label>
        <label className="vnote"><span>메모 <em>(선택)</em></span><input value={note} onChange={e => setNote(e.target.value)} maxLength={40} placeholder="예: 가족 여행" aria-label="휴가 메모" /></label>
        <button className="btn sm" type="submit" disabled={busy}>{busy ? '저장 중…' : '휴가 등록'}</button>
      </form>
      {!list.length ? <p className="note" style={{ margin: '10px 0 0' }}>등록된 휴가가 없습니다.</p>
        : <div className="vaclist">
            {list.map(v => {
              const b = impact(vacations, v.start_day, v.end_day);
              return (
                <div key={v.id} className={'vacrow' + (onVacation([v], techId, t0) ? ' now' : '')}>
                  <div className="vinfo">
                    <b>{fmtRange(v)}</b>{onVacation([v], techId, t0) && <span className="vtag">휴가 중</span>}{v.note && <span className="vmemo">{v.note}</span>}
                    <div className={'vimpact' + (b.length ? ' on' : '')}>{b.length ? '접수 불가 — ' + impactText(b) : '접수 영향 없음'}</div>
                  </div>
                  <button type="button" className="btn sm ghost" onClick={() => remove(v)} aria-label={`휴가 ${fmtRange(v)} 삭제`}>삭제</button>
                </div>
              );
            })}
          </div>}
    </div>
  );
}
