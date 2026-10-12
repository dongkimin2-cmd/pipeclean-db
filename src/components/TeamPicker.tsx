import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Request, Team, TechRef } from '../lib/types';

/** 승인된 기사·관리자 목록 (동행 기사 선택용, v18 list_techs). 못 받으면 빈 목록 */
export function useTechs() {
  const [techs, setTechs] = useState<TechRef[]>([]);
  useEffect(() => { api.listTechs().then(setTechs).catch(() => setTechs([])); }, []);
  return techs;
}

/** 요청의 정·부 기사 연락처(캘린더 초대용) — 목록에 없으면 이름만 */
export function teamOf(r: Request, techs: TechRef[]) {
  const find = (id: string | null | undefined, name: string | null | undefined) => {
    const t = id ? techs.find(x => x.id === id) : undefined;
    return t ? { name: t.name, phone: t.phone, email: t.email ?? '' } : name ? { name, phone: '', email: '' } : null;
  };
  return { lead: find(r.assignee_id, r.assignee_name), sub: find(r.assignee2_id, r.assignee2_name) };
}

/** 정·부 기사 선택 (2인 1조, 28차). 부는 선택 — 정과 같은 사람은 고를 수 없음.
 *  41차: 그 일정 날짜에 휴가인 기사(offIds)는 **목록에 나오지 않음**(예전엔 " · 휴가" 표시만 하고 고를 수 있었음).
 *  이미 정·부로 지정돼 있던 사람이 그 날 휴가면 그 사람만 "이름 · 휴가" 로 남기고 아래에 경고 — 다른 기사로 바꾸면 목록에서 사라짐 */
export function TeamPicker({ techs, team, onChange, leadLabel = '정 (대표 기사)', subLabel = '부 (동행 기사, 선택)', offIds }: {
  techs: TechRef[]; team: Team; onChange: (t: Team) => void; leadLabel?: string; subLabel?: string;
  offIds?: Set<string>;   // 그 일정 날짜에 휴가인 기사 — 41차: 목록에서 뺌(이미 지정된 사람만 "· 휴가" 로 남김)
}) {
  const off = (t: TechRef) => offIds?.has(t.id) ? ' · 휴가' : '';
  const isOff = (id: string) => !!offIds?.has(id);
  const picked = [team.lead.id, team.sub?.id].filter((id): id is string => !!id && !!offIds?.has(id)).map(id => techs.find(t => t.id === id)?.name ?? '');
  const pick = (id: string) => { const t = techs.find(x => x.id === id); return t ? { id: t.id, name: t.name } : { id: null, name: null }; };
  const leadId = team.lead.id ?? '', subId = team.sub?.id ?? '';
  // 목록에 없는 이름(옛 건·수동 입력)은 그대로 보이게 옵션 하나 추가
  const extra = (id: string | null | undefined, name: string | null | undefined) => id && name && !techs.some(t => t.id === id) ? <option value={id}>{name}</option> : null;
  return (
    <div className="teampick">
      <label><span>{leadLabel}</span>
        <select value={leadId} onChange={e => { const l = pick(e.target.value); onChange({ lead: l, sub: team.sub && team.sub.id === l.id ? null : team.sub }); }} aria-label="정 기사">
          <option value="">선택</option>
          {extra(team.lead.id, team.lead.name)}
          {techs.filter(t => !isOff(t.id) || t.id === leadId).map(t => <option key={t.id} value={t.id}>{t.name}{t.role === 'admin' ? ' (관리자)' : ''}{off(t)}</option>)}
        </select></label>
      <label><span>{subLabel}</span>
        <select value={subId} onChange={e => onChange({ ...team, sub: e.target.value ? pick(e.target.value) : null })} aria-label="부 기사">
          <option value="">없음</option>
          {extra(team.sub?.id, team.sub?.name)}
          {techs.filter(t => t.id !== leadId && (!isOff(t.id) || t.id === subId)).map(t => <option key={t.id} value={t.id}>{t.name}{t.role === 'admin' ? ' (관리자)' : ''}{off(t)}</option>)}
        </select></label>
      {picked.length > 0 && <div className="warn teamoff">⚠ {picked.join(', ')} 기사는 이 날 휴가로 등록되어 있습니다 — 다른 기사로 바꿔 주세요</div>}
      {picked.length === 0 && offIds && techs.some(t => isOff(t.id)) && <div className="note teamhid">이 날 휴가인 기사({techs.filter(t => isOff(t.id)).map(t => t.name).join(', ')})는 목록에 나오지 않습니다</div>}
    </div>
  );
}
