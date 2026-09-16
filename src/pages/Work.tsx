import { useState } from 'react';
import { api } from '../api';
import Checklist from '../components/Checklist';
import { JobRow } from '../components/JobList';
import { ListToolbar, Pager, useListTools } from '../components/ListTools';
import RequestCard, { MapLink } from '../components/RequestCard';
import { TIMES } from '../components/RequestFields';
import { useMe } from '../lib/auth';
import { useRequests } from '../lib/data';
import { today } from '../lib/format';
import { addDispatchEvent, syncRequests, toRow } from '../lib/google';
import type { ChecklistKind } from '../lib/checklist';
import type { Request } from '../lib/types';
import { useUi } from '../lib/ui';

/** 기사: 내가 접수한 건(접수완료·출동중) */
export function useMyWork() {
  const me = useMe();
  const { requests } = useRequests();
  return requests.filter(r => (r.status === '접수완료' || r.status === '출동중') && (r.assignee_id === me.id || (!r.assignee_id && r.assignee_name === me.name)));
}

/** 진행 중 탭 — 시공일 순 목록(날짜·주소) → 누르면 세부 카드. 접수완료: [출동] → 작업 전 체크 → 출동중 · 출동중: [완료] → 작업 후 체크 → 작업 리포트. 시공 일정 수정 가능 */
export default function Work({ onStart }: { onStart: (r: Request) => void }) {
  const me = useMe();
  const mine = useMyWork();
  const { reload } = useRequests();
  const { toast, confirm } = useUi();
  const t = useListTools(mine, { withAssignee: false, defaultSort: 'wish_asc' });   // 검색 · 단지 · 정렬(기본 일정 빠른순) · 페이지
  const [open, setOpen] = useState<string | null>(null);   // 세부 카드가 열린 건
  const [chk, setChk] = useState<{ r: Request; kind: ChecklistKind } | null>(null);
  const [editing, setEditing] = useState<Request | null>(null);   // 시공 일정 수정 중인 건
  const [busy, setBusy] = useState(false);

  /** 상태·일정이 바뀐 뒤 최신 행을 구글 '신청 목록' 시트에 반영 (실패해도 무시) */
  async function syncAfter(id: string) {
    try { const r = (await api.listRequests()).find(x => x.id === id); if (r) void syncRequests([toRow(r)]); } catch { /* 무시 */ }
  }
  async function hold(r: Request) {
    if (!await confirm(`${r.addr} 건을 신청 목록(신규)으로 되돌릴까요? 담당이 해제됩니다.`, '되돌리기')) return;
    try { await api.setRequestStatus(r.id, '신규'); await reload(); toast('신청 목록으로 되돌렸습니다'); setOpen(null); void syncAfter(r.id); }
    catch (e) { toast('실패: ' + (e as Error).message); }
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
  /** 시공 일정·메모 변경 → DB · 시트 · (일정이 바뀌면) 캘린더 기존 일정 삭제 후 재생성 */
  async function saveSchedule(r: Request, wish: string, extras: string) {
    setBusy(true);
    try {
      await api.updateRequest(r.id, { wish, extras }); await reload();
      if (wish !== r.wish) addDispatchEvent({ ...r, wish, extras }, me, true);
      void syncAfter(r.id);
      toast(wish !== r.wish ? '시공 일정을 바꿨습니다 — 캘린더 일정도 옮겨집니다' : '메모를 저장했습니다'); setEditing(null);
    } catch (e) { toast('실패: ' + (e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <section>
      {mine.length > 0 && <ListToolbar t={t} placeholder="검색: 동·호수, 연락처, 평형" />}
      {t.filtered && <div className="reqsum"><span className="note" style={{ margin: 0 }}>{t.all.length}건 표시</span></div>}
      <div className="worklist">
        {!mine.length && <div className="empty"><b>진행 중인 건이 없습니다</b>신청 탭에서 "접수" 를 누르면 여기로 모입니다.</div>}
        {mine.length > 0 && !t.items.length && <div className="empty"><b>조건에 맞는 건이 없습니다</b>검색어나 단지를 바꿔 보세요.</div>}
        {t.items.map(r => {
          const isOpen = open === r.id;
          return (
            <JobRow key={r.id} r={r} open={isOpen} onToggle={() => { setOpen(isOpen ? null : r.id); setEditing(null); }}>
                <RequestCard r={r} actions={<>
                  {r.status === '접수완료' && <button className="btn sm full" onClick={() => setChk({ r, kind: 'pre' })}>출동 · 작업 전 체크</button>}
                  {r.status === '출동중' && (r.checklist?.post
                    ? <button className="btn sm full" onClick={() => onStart(r)}>작업 리포트 작성</button>
                    : <button className="btn sm full" onClick={() => setChk({ r, kind: 'post' })}>완료 · 작업 후 체크</button>)}
                  <button className="btn sm ghost" onClick={() => setEditing(editing?.id === r.id ? null : r)}>{editing?.id === r.id ? '수정 취소' : '일정 · 메모 수정'}</button>
                  <MapLink addr={r.addr} />
                  <button className="btn sm ghost" onClick={() => hold(r)}>보류 · 신청 목록으로</button>
                </>} />
              {editing?.id === r.id && <ScheduleEditor r={r} busy={busy} onSave={(w, x) => saveSchedule(r, w, x)} onCancel={() => setEditing(null)} />}
            </JobRow>
          );
        })}
      </div>
      <Pager t={t} />
      {chk && <Checklist kind={chk.kind} addr={chk.r.addr} busy={busy} onDone={done} onCancel={() => !busy && setChk(null)} />}
    </section>
  );
}

/** 항목(extras)에서 "메모: …" 조각을 떼어 냄 → { memo, rest } (조각 구분자 ' · ') */
function splitMemo(extras: string) {
  const parts = extras.split(' · ').map(x => x.trim()).filter(Boolean);
  const memo = parts.filter(x => x.startsWith('메모:')).map(x => x.replace(/^메모:\s*/, '')).join(' / ');
  return { memo, rest: parts.filter(x => !x.startsWith('메모:')) };
}

/** 시공 일정·메모 수정 — 고객과 통화 후 날짜·시간대를 바꾸고, 통화 내용·현장 메모를 남김(항목의 "메모: …" 로 저장돼 카드·시트에 보임) */
function ScheduleEditor({ r, busy, onSave, onCancel }: { r: Request; busy: boolean; onSave: (wish: string, extras: string) => void; onCancel: () => void }) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:\s+(.+))?$/.exec(r.wish.trim());
  const cur = splitMemo(r.extras);
  const [date, setDate] = useState(m?.[1] ?? today());
  const [time, setTime] = useState(m?.[2] ?? '');
  const [memo, setMemo] = useState(cur.memo);
  const wish = date ? (time ? `${date} ${time}` : date) : '';
  const mm = memo.replace(/\s+/g, ' ').trim().slice(0, 300);
  const extras = [...cur.rest, ...(mm ? ['메모: ' + mm] : [])].join(' · ');
  const changed = wish !== r.wish || extras !== r.extras;
  return (
    <div className="sizes-editor schedit">
      <div className="note" style={{ marginTop: 0, marginBottom: 8 }}>고객과 협의한 시공 일정으로 바꾸고, 통화 내용이나 현장 메모를 남깁니다. 일정이 바뀌면 캘린더 일정과 구글 신청 목록 시트도 함께 바뀝니다.</div>
      <div className="two">
        <div><label>시공 날짜</label><input type="date" value={date} onChange={e => setDate(e.target.value)} aria-label="시공 날짜" /></div>
        <div><label>시간대</label>
          <select value={time} onChange={e => setTime(e.target.value)} aria-label="시공 시간대">
            <option value="">시간 미정</option>{TIMES.map(x => <option key={x} value={x}>{x}</option>)}{time && !TIMES.includes(time) && <option value={time}>{time}</option>}
          </select></div>
      </div>
      <div style={{ marginTop: 8 }}><label>메모 <span style={{ fontWeight: 400 }}>(고객 요청·통화 내용·현장 특이사항, 300자)</span></label>
        <textarea value={memo} onChange={e => setMemo(e.target.value)} rows={3} maxLength={300} placeholder="예: 고객 요청으로 오후로 변경, 방문 전 전화" aria-label="메모" /></div>
      <div className="row" style={{ marginTop: 10 }}>
        <button type="button" className="btn sm ghost" onClick={onCancel} disabled={busy}>취소</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn sm" onClick={() => wish ? onSave(wish, extras) : undefined} disabled={busy || !date || !changed}>{busy ? '저장 중…' : '저장'}</button>
      </div>
    </div>
  );
}
