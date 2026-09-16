import { useState } from 'react';
import { api } from '../api';
import Checklist from '../components/Checklist';
import { ListToolbar, Pager, useListTools } from '../components/ListTools';
import RequestCard, { MapLink } from '../components/RequestCard';
import { useMe } from '../lib/auth';
import { useRequests } from '../lib/data';
import { syncRequests, toRow } from '../lib/google';
import type { ChecklistKind } from '../lib/checklist';
import type { Request } from '../lib/types';
import { useUi } from '../lib/ui';

/** 기사: 내가 접수한 건(접수완료·출동중) */
export function useMyWork() {
  const me = useMe();
  const { requests } = useRequests();
  return requests.filter(r => (r.status === '접수완료' || r.status === '출동중') && (r.assignee_id === me.id || (!r.assignee_id && r.assignee_name === me.name)));
}

/** 진행 중 탭 — 접수완료: [출동] → 작업 전 체크리스트 → 출동중 · 출동중: [완료] → 작업 후 체크리스트 → 작업 리포트 작성(RecordForm) → 완료 */
export default function Work({ onStart }: { onStart: (r: Request) => void }) {
  const me = useMe();
  const mine = useMyWork();
  const { reload } = useRequests();
  const { toast, confirm } = useUi();
  const t = useListTools(mine, { withAssignee: false });   // 검색 · 단지 · 정렬 · 페이지
  const [chk, setChk] = useState<{ r: Request; kind: ChecklistKind } | null>(null);
  const [busy, setBusy] = useState(false);

  async function hold(r: Request) {
    if (!await confirm(`${r.addr} 건을 신청 목록(신규)으로 되돌릴까요? 담당이 해제됩니다.`, '되돌리기')) return;
    try { await api.setRequestStatus(r.id, '신규'); await reload(); toast('신청 목록으로 되돌렸습니다'); void syncAfter(r.id); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  /** 상태가 바뀐 뒤 최신 행을 구글 '신청 목록' 시트에 반영 (실패해도 무시) */
  async function syncAfter(id: string) {
    try { const r = (await api.listRequests()).find(x => x.id === id); if (r) void syncRequests([toRow(r)]); } catch { /* 무시 */ }
  }
  /** 체크리스트 모두 확인 → 기록 저장 후 다음 단계 */
  async function done(items: string[]) {
    if (!chk) return;
    const { r, kind } = chk; setBusy(true);
    try {
      await api.saveChecklist(r.id, kind, { done_at: new Date().toISOString(), by: me.name, items });
      if (kind === 'pre') { await api.setRequestStatus(r.id, '출동중', { id: me.id, name: me.name }); await reload(); toast('출동 중으로 바뀌었습니다'); void syncAfter(r.id); setChk(null); }
      else { await reload(); setChk(null); onStart({ ...r, checklist: { ...(r.checklist ?? {}), post: { done_at: '', by: me.name, items } } }); }
    } catch (e) { toast('실패: ' + (e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <section>
      {mine.length > 0 && <ListToolbar t={t} placeholder="검색: 동·호수, 연락처, 평형" />}
      {t.filtered && <div className="reqsum"><span className="note" style={{ margin: 0 }}>{t.all.length}건 표시</span></div>}
      <div className="cardgrid">
        {!mine.length && <div className="empty"><b>진행 중인 건이 없습니다</b>신청 탭에서 "접수" 를 누르면 여기로 모입니다.</div>}
        {mine.length > 0 && !t.items.length && <div className="empty"><b>조건에 맞는 건이 없습니다</b>검색어나 단지를 바꿔 보세요.</div>}
        {t.items.map(r => (
          <RequestCard key={r.id} r={r} actions={<>
            {r.status === '접수완료' && <button className="btn sm full" onClick={() => setChk({ r, kind: 'pre' })}>출동 · 작업 전 체크</button>}
            {r.status === '출동중' && (r.checklist?.post
              ? <button className="btn sm full" onClick={() => onStart(r)}>작업 리포트 작성</button>
              : <button className="btn sm full" onClick={() => setChk({ r, kind: 'post' })}>완료 · 작업 후 체크</button>)}
            <MapLink addr={r.addr} />
            <button className="btn sm ghost" onClick={() => hold(r)}>보류 · 신청 목록으로</button>
          </>} />
        ))}
      </div>
      <Pager t={t} />
      {chk && <Checklist kind={chk.kind} addr={chk.r.addr} busy={busy} onDone={done} onCancel={() => !busy && setChk(null)} />}
    </section>
  );
}
