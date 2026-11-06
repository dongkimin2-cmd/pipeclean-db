import type { ReactNode } from 'react';
import { isAutoTeam, teamLabel, type Request, type TeamRow } from '../lib/types';
import { fmtTs, fmtWish, mapHref, telHref } from '../lib/format';

export function MapLink({ addr }: { addr: string }) {
  return <a className="btn sm ghost" style={{ textDecoration: 'none' }} href={mapHref(addr)} target="_blank" rel="noreferrer">지도</a>;
}

const SOURCE: Record<Request['source'], string> = { form: '구글 폼', web: '앱 신청', manual: '수동 추가' };

/** 신청 뒤 1분 넘게 지나 바뀐 건이면 "수정 시각" 표시(48차) — 상태·기사·일정·기록 어느 것이든 마지막으로 바뀐 때 */
const edited = (r: Request) => new Date(r.updated_at).getTime() - new Date(r.submitted_at).getTime() > 60_000;

/** 신청 카드 — 상태 알약 · 신청 시각 / 주소(제목) / 연락처·항목 / 희망 일시 + 버튼(호출 쪽에서 채움) */
/** team(45차): 출동 팀 — 있으면 상태 알약 옆에 "1팀" 배지(자동 배정 건은 "1팀 · 자동") */
export default function RequestCard({ r, showAssignee, team, actions }: { r: Request; showAssignee?: boolean; team?: TeamRow | null; actions: ReactNode }) {
  const pill = r.status === '신규' ? 'new' : r.status === '접수완료' ? 'acc' : r.status === '출동중' ? 'go' : 'done';
  const items = r.extras.split(' · ').map(s => s.trim()).filter(Boolean).map(s => s.replace(/^평형·가격:\s*/, ''));
  return (
    <div className={'req st-' + r.status}>
      <div className="rtop">
        <span className={'pill ' + pill}>{r.status}{showAssignee && r.assignee_name && r.status !== '신규' ? ` · ${teamLabel(r)}` : ''}</span>
        {team && r.status !== '신규' && <span className="pill team" title={isAutoTeam(r, team) ? '단지 우선순위에 따라 자동 배정된 건' : '지정된 기사가 속한 팀'}>{team.name}{isAutoTeam(r, team) ? ' · 자동' : ''}</span>}
        <span className="rwhen">신청 {fmtTs(r.submitted_at).slice(5)} · {SOURCE[r.source] ?? r.source}{edited(r) && <><br />수정 {fmtTs(r.updated_at).slice(5)}</>}</span>
      </div>
      {/* 이름은 받지 않음 — 주소가 카드 제목 */}
      <div className="rname">{r.addr}</div>
      <div className="rmeta">
        {r.phone && <a href={telHref(r.phone)}>{r.phone}</a>}
        {items.map((s, i) => <span key={i}><span className="sep">· </span>{s}</span>)}
      </div>
      <div className="rbot">
        {r.wish ? <span className="pill wish">{r.status === '신규' ? '희망' : '시공'} {fmtWish(r.wish)}</span> : <span />}   {/* 접수 뒤에는 확정된 시공 일시 */}
        <div className="racts acts">{actions}</div>
      </div>
    </div>
  );
}
