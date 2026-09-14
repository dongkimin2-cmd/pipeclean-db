import { api } from '../api';
import { ListToolbar, Pager, useListTools } from '../components/ListTools';
import RequestCard, { MapLink } from '../components/RequestCard';
import { useMe } from '../lib/auth';
import { useRequests } from '../lib/data';
import type { Request } from '../lib/types';
import { useUi } from '../lib/ui';

/** 기사: 내가 출동 시작한 건 */
export function useMyWork() {
  const me = useMe();
  const { requests } = useRequests();
  return requests.filter(r => r.status === '출동중' && (r.assignee_id === me.id || (!r.assignee_id && r.assignee_name === me.name)));
}

export default function Work({ onStart }: { onStart: (r: Request) => void }) {
  const mine = useMyWork();
  const { reload } = useRequests();
  const { toast } = useUi();
  const t = useListTools(mine, { withAssignee: false });   // 검색 · 단지 · 정렬 · 페이지

  async function hold(r: Request) {
    try { await api.setRequestStatus(r.id, '신규'); await reload(); toast('신청 목록으로 되돌렸습니다'); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  return (
    <section>
      {mine.length > 0 && <ListToolbar t={t} placeholder="검색: 동·호수, 연락처, 평형" />}
      {t.filtered && <div className="reqsum"><span className="note" style={{ margin: 0 }}>{t.all.length}건 표시</span></div>}
      <div className="cardgrid">
        {!mine.length && <div className="empty"><b>진행 중인 건이 없습니다</b>신청 탭에서 출동 시작을 누르면 여기로 모입니다.</div>}
        {mine.length > 0 && !t.items.length && <div className="empty"><b>조건에 맞는 건이 없습니다</b>검색어나 단지를 바꿔 보세요.</div>}
        {t.items.map(r => (
          <RequestCard key={r.id} r={r} actions={<>
            <button className="btn sm full" onClick={() => onStart(r)}>시공 결과 입력</button>
            <MapLink addr={r.addr} />
            <button className="btn sm ghost" onClick={() => hold(r)}>보류 · 신청 목록으로</button>
          </>} />
        ))}
      </div>
      <Pager t={t} />
    </section>
  );
}
