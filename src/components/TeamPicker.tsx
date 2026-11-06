import { useEffect, useState } from 'react';
import { api } from '../api';
import { sameCrew, type Team, type TeamRow, type TechRef } from '../lib/types';

/** 승인된 기사·관리자 목록 (동행 기사 선택용, v18 list_techs). 못 받으면 빈 목록 */
export function useTechs() {
  const [techs, setTechs] = useState<TechRef[]>([]);
  useEffect(() => { api.listTechs().then(setTechs).catch(() => setTechs([])); }, []);
  return techs;
}

/** 출동 팀 목록 (45차, v24) — 승인 사용자 읽기. 못 받으면 빈 목록. reload 로 다시 읽음 */
export function useTeams() {
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const reload = () => api.listTeams().then(t => { setTeams(t); setError(null); }).catch(e => { setTeams([]); setError((e as Error).message); });
  useEffect(() => { void reload(); }, []);
  return { teams, error, reload };
}

/** 정·부 기사 선택 (2인 1조, 28차). 부는 선택 — 정과 같은 사람은 고를 수 없음.
 *  41차: 그 일정 날짜에 휴가인 기사(offIds)는 **목록에 나오지 않음**(예전엔 " · 휴가" 표시만 하고 고를 수 있었음). 47차: 요일 휴무(그 시간대)도 offIds 에 들어옴
 *  이미 정·부로 지정돼 있던 사람이 그 날 휴가면 그 사람만 "이름 · 휴가" 로 남기고 아래에 경고 — 다른 기사로 바꾸면 목록에서 사라짐 */
export function TeamPicker({ techs, team, onChange, leadLabel = '정 (대표 기사)', subLabel = '부 (동행 기사, 선택)', offIds }: {
  techs: TechRef[]; team: Team; onChange: (t: Team) => void; leadLabel?: string; subLabel?: string;
  offIds?: Set<string>;   // 그 일정 날짜에 휴가인 기사 — 41차: 목록에서 뺌(이미 지정된 사람만 "· 휴가" 로 남김)
}) {
  // 48차: 맨 위 "팀으로 채우기" — 팀을 고르면 정·부가 그 팀 구성으로 채워짐(등록된 팀이 있을 때만). 지금 정·부가 어떤 팀과 똑같으면 그 팀이 선택돼 보임
  const tms = useTeams();
  const pickedTeam = tms.teams.find(t => sameCrew(t, { assignee_id: team.lead.id, assignee2_id: team.sub?.id ?? null }))?.id ?? '';
  const fillTeam = (id: string) => {
    const t = tms.teams.find(x => x.id === id); if (!t) return;
    const lead = techs.find(x => x.id === t.lead_id), sub = t.sub_id ? techs.find(x => x.id === t.sub_id) : undefined;
    onChange({ lead: lead ? { id: lead.id, name: lead.name } : { id: null, name: null }, sub: sub ? { id: sub.id, name: sub.name } : null });
  };
  const off = (t: TechRef) => offIds?.has(t.id) ? ' · 휴가' : '';
  const isOff = (id: string) => !!offIds?.has(id);
  const picked = [team.lead.id, team.sub?.id].filter((id): id is string => !!id && !!offIds?.has(id)).map(id => techs.find(t => t.id === id)?.name ?? '');
  const pick = (id: string) => { const t = techs.find(x => x.id === id); return t ? { id: t.id, name: t.name } : { id: null, name: null }; };
  const leadId = team.lead.id ?? '', subId = team.sub?.id ?? '';
  // 목록에 없는 이름(옛 건·수동 입력)은 그대로 보이게 옵션 하나 추가
  const extra = (id: string | null | undefined, name: string | null | undefined) => id && name && !techs.some(t => t.id === id) ? <option value={id}>{name}</option> : null;
  return (
    <div className="teampick">
      {tms.teams.length > 0 && <label className="teamfill"><span>팀으로 채우기</span>
        <select value={pickedTeam} onChange={e => fillTeam(e.target.value)} aria-label="팀 선택">
          <option value="">직접 선택</option>
          {tms.teams.map(t => <option key={t.id} value={t.id}>{t.name} — {techs.find(x => x.id === t.lead_id)?.name ?? '정 없음'}{t.sub_id ? ' · ' + (techs.find(x => x.id === t.sub_id)?.name ?? '') : ''}{[t.lead_id, t.sub_id].some(id => id && offIds?.has(id)) ? ' (휴가·휴무)' : ''}</option>)}
        </select></label>}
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
