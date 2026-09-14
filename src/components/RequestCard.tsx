import type { ReactNode } from 'react';
import type { Request } from '../lib/types';
import { fmtTs, mapHref, telHref } from '../lib/format';

export function MapLink({ addr }: { addr: string }) {
  return <a className="btn sm ghost" style={{ textAlign: 'center', textDecoration: 'none' }} href={mapHref(addr)} target="_blank" rel="noreferrer">지도</a>;
}

/** 신청 카드 — 버튼 영역은 호출 쪽에서 채움 */
export default function RequestCard({ r, showAssignee, actions }: { r: Request; showAssignee?: boolean; actions: ReactNode }) {
  return (
    <div className={'req st-' + r.status}>
      {/* 이름은 받지 않음 — 주소가 카드 제목 */}
      <div className="rtop"><span className="rname">{r.addr}</span><span className="rst">{r.status}</span></div>
      <div className="rmeta">
        {r.phone && <><a href={telHref(r.phone)}>{r.phone}</a> · </>}
        {r.wish && <>희망 {r.wish} · </>}
        {showAssignee && r.assignee_name && <>담당 <span className="who">{r.assignee_name}</span> · </>}
        {r.status === '완료'
          ? <>완료 <span style={{ fontFamily: 'var(--mono)' }}>{fmtTs(r.completed_at ?? r.updated_at)}</span></>
          : <>신청 <span style={{ fontFamily: 'var(--mono)' }}>{fmtTs(r.submitted_at)}</span></>}
      </div>
      {r.extras && <div className="rmeta">{r.extras}</div>}
      <div className="racts">{actions}</div>
    </div>
  );
}
