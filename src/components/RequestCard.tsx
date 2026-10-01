import type { ReactNode } from 'react';
import { teamLabel, type Request } from '../lib/types';
import { fmtTs, fmtWish, mapHref, telHref } from '../lib/format';

export function MapLink({ addr }: { addr: string }) {
  return <a className="btn sm ghost" style={{ textDecoration: 'none' }} href={mapHref(addr)} target="_blank" rel="noreferrer">지도</a>;
}

const SOURCE: Record<Request['source'], string> = { form: '구글 폼', web: '앱 신청', manual: '수동 추가' };

/** 신청 카드 — 상태 알약 · 신청 시각 / 주소(제목) / 연락처·항목 / 희망 일시 + 버튼(호출 쪽에서 채움) */
export default function RequestCard({ r, showAssignee, actions }: { r: Request; showAssignee?: boolean; actions: ReactNode }) {
  const pill = r.status === '신규' ? 'new' : r.status === '접수완료' ? 'acc' : r.status === '출동중' ? 'go' : 'done';
  const items = r.extras.split(' · ').map(s => s.trim()).filter(Boolean).map(s => s.replace(/^평형·가격:\s*/, ''));
  return (
    <div className={'req st-' + r.status}>
      <div className="rtop">
        <span className={'pill ' + pill}>{r.status}{showAssignee && r.assignee_name && r.status !== '신규' ? ` · ${teamLabel(r)}` : ''}</span>
        <span className="rwhen">신청 {fmtTs(r.submitted_at).slice(5)} · {SOURCE[r.source] ?? r.source}</span>
      </div>
      {/* 이름은 받지 않음 — 주소가 카드 제목 */}
      <div className="rname">{r.addr}</div>
      <div className="rmeta">
        {r.phone && <a href={telHref(r.phone)}>{r.phone}</a>}
        {items.map((s, i) => <span key={i}><span className="sep">· </span>{s}</span>)}
      </div>
      <div className="rbot">
        {r.wish ? <span className="pill wish">{r.status === '신규' ? '희망' : '시공'} {fmtWish(r.wish)}</span> : <span />}   {/* 접수 뒤에는 확정된 시공 일시 */}
        <div className="racts">{actions}</div>
      </div>
    </div>
  );
}
