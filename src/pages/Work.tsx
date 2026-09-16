import { useState } from 'react';
import { api } from '../api';
import Checklist from '../components/Checklist';
import { ListToolbar, Pager, useListTools } from '../components/ListTools';
import RequestCard, { MapLink } from '../components/RequestCard';
import { TIMES } from '../components/RequestFields';
import { useMe } from '../lib/auth';
import { useRequests } from '../lib/data';
import { dow, today } from '../lib/format';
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

/** "2026-09-17 11:00~13:00" → { d: '9/17', w: '목', t: '11:00~13:00' } */
function splitWish(wish: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:\s+(.+))?$/.exec(wish.trim());
  if (!m) return { d: wish || '일정 미정', w: '', t: '' };
  const t = (m[4] ?? '').replace(/^(\d{1,2}):00~(\d{1,2}):00$/, '$1~$2시');   // 목록 칸이 좁아 "11:00~13:00" → "11~13시"
  return { d: `${Number(m[2])}/${Number(m[3])}`, w: dow(`${m[1]}-${m[2]}-${m[3]}`), t };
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
  /** 시공 일정 변경 → DB · 시트 · 캘린더(기존 일정 삭제 후 재생성) */
  async function saveSchedule(r: Request, wish: string) {
    setBusy(true);
    try {
      await api.updateRequest(r.id, { wish }); await reload();
      addDispatchEvent({ ...r, wish }, me, true); void syncAfter(r.id);
      toast('시공 일정을 바꿨습니다 — 캘린더 일정도 옮겨집니다'); setEditing(null);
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
          const w = splitWish(r.wish); const isOpen = open === r.id;
          return (
            <div key={r.id} className={'wjob' + (isOpen ? ' open' : '')}>
              <button type="button" className={'wrow' + (r.status === '출동중' ? ' go' : '')} onClick={() => { setOpen(isOpen ? null : r.id); setEditing(null); }} aria-expanded={isOpen}>
                <span className="wdate"><b>{w.d}</b><small>{w.w ? `(${w.w}) ` : ''}{w.t || (w.w ? '시간 미정' : '')}</small></span>
                <span className="waddr">{r.addr}<small><span className={'pill ' + (r.status === '출동중' ? 'go' : 'acc')}>{r.status}</span>{r.phone}</small></span>
                <span className="wchev" aria-hidden="true">{isOpen ? '▴' : '▾'}</span>
              </button>
              {isOpen && (
                <RequestCard r={r} actions={<>
                  {r.status === '접수완료' && <button className="btn sm full" onClick={() => setChk({ r, kind: 'pre' })}>출동 · 작업 전 체크</button>}
                  {r.status === '출동중' && (r.checklist?.post
                    ? <button className="btn sm full" onClick={() => onStart(r)}>작업 리포트 작성</button>
                    : <button className="btn sm full" onClick={() => setChk({ r, kind: 'post' })}>완료 · 작업 후 체크</button>)}
                  <button className="btn sm ghost" onClick={() => setEditing(editing?.id === r.id ? null : r)}>{editing?.id === r.id ? '수정 취소' : '일정 수정'}</button>
                  <MapLink addr={r.addr} />
                  <button className="btn sm ghost" onClick={() => hold(r)}>보류 · 신청 목록으로</button>
                </>} />
              )}
              {isOpen && editing?.id === r.id && <ScheduleEditor r={r} busy={busy} onSave={w => saveSchedule(r, w)} onCancel={() => setEditing(null)} />}
            </div>
          );
        })}
      </div>
      <Pager t={t} />
      {chk && <Checklist kind={chk.kind} addr={chk.r.addr} busy={busy} onDone={done} onCancel={() => !busy && setChk(null)} />}
    </section>
  );
}

/** 시공 일정 수정 — 고객과 통화 후 날짜·시간대를 바꿈. 시간대는 접수 시간대 4개 + 시간 미정 */
function ScheduleEditor({ r, busy, onSave, onCancel }: { r: Request; busy: boolean; onSave: (wish: string) => void; onCancel: () => void }) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:\s+(.+))?$/.exec(r.wish.trim());
  const [date, setDate] = useState(m?.[1] ?? today());
  const [time, setTime] = useState(m?.[2] ?? '');
  const wish = date ? (time ? `${date} ${time}` : date) : '';
  return (
    <div className="sizes-editor schedit">
      <div className="note" style={{ marginTop: 0, marginBottom: 8 }}>고객과 협의한 시공 일정으로 바꿉니다. 캘린더 일정과 구글 신청 목록 시트도 함께 바뀝니다.</div>
      <div className="two">
        <div><label>시공 날짜</label><input type="date" value={date} onChange={e => setDate(e.target.value)} aria-label="시공 날짜" /></div>
        <div><label>시간대</label>
          <select value={time} onChange={e => setTime(e.target.value)} aria-label="시공 시간대">
            <option value="">시간 미정</option>{TIMES.map(x => <option key={x} value={x}>{x}</option>)}{time && !TIMES.includes(time) && <option value={time}>{time}</option>}
          </select></div>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <button type="button" className="btn sm ghost" onClick={onCancel} disabled={busy}>취소</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn sm" onClick={() => wish ? onSave(wish) : undefined} disabled={busy || !date || wish === r.wish}>{busy ? '저장 중…' : '일정 저장'}</button>
      </div>
    </div>
  );
}
