/** 관리자 · 완료 기록(#/done) — 완료 처리된 시공 건 전부를 표로(구글 '시공 기록' 시트와 같은 열 구성).
 *  38·39차: "＋ 기록 추가" = 관리자가 완료 기록을 직접 추가. 등록되지 않은 단지를 수동으로 추가한 건(isOffBooks)은 "통계 제외" 표시 — 이 표에는 보이지만 매출 합계·현황·기사 실적에서 빠짐
 *  36차: 행의 "수정" → components/RecordEdit(앱 기록 + 구글 시트·PDF 갱신)
 *  검색(주소·연락처·기사 정·부) · 단지 · 완료 월 · 정렬 · 20건 페이지 · CSV 내려받기. 리포트 폴더/PDF 는 구글 드라이브 링크 */
import { useMemo, useState } from 'react';
import { api } from '../api';
import { Pager, usePaging, aptOf, wishKey } from '../components/ListTools';
import RecordEdit from '../components/RecordEdit';
import { useAptNames, useRequests } from '../lib/data';
import { f1, fmtTs } from '../lib/format';
import { isOffBooks, type Request } from '../lib/types';
import { useUi } from '../lib/ui';
import { priceOf, won } from './Stats';

type Sort = 'done_desc' | 'done_asc' | 'work_desc' | 'work_asc';
const SORTS: [Sort, string][] = [['work_desc', '시공일 최신순'], ['work_asc', '시공일 오래된순'], ['done_desc', '완료일 최신순'], ['done_asc', '완료일 오래된순']];
export const sizeOf = (r: Request) => (/(\d+\s*평형)/.exec(r.extras)?.[1]) ?? '';
export const ntu = (d: number | null | undefined, c: number | null | undefined) => (d === null || d === undefined) && (c === null || c === undefined) ? '—' : `${f1(d)} → ${f1(c)}`;
const monthOf = (r: Request) => (r.completed_at ?? r.updated_at).slice(0, 7);
/** 37·39차: 시공일 정렬은 시공 시간대까지 포함 — 최신순이면 같은 날에도 늦은 시간대가 위(12시 건 위, 9시 건 아래), 오래된순이면 그 반대.
 *  시공일 = 리포트의 work_date(없으면 완료일). 시공 시각 = 예약 시간대의 시작 시각(예약 날짜가 시공일과 같을 때 — "9:00~11:00" → 09:00), 없으면 완료 처리 시각.
 *  예전엔 날짜만 비교해 같은 날 건들이 신청이 늦게 들어온 순으로 남아 있었음 */
export const workDay = (r: Request) => r.record?.work_date || (r.completed_at ?? r.updated_at).slice(0, 10);
export const workTime = (r: Request) => {
  const k = wishKey(r.wish);   // "YYYY-MM-DD HH:MM" (시간 미정이면 99:99)
  if (k.slice(0, 10) === workDay(r) && /^\d{2}:\d{2}$/.test(k.slice(11)) && k.slice(11) !== '99:99') return k.slice(11);
  const t = new Date(r.completed_at ?? r.updated_at);
  return isNaN(t.getTime()) ? '99:99' : `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
};
/** 35차: 기사 칸은 출동 팀(정·부) — 정 = 배정된 대표 기사(없으면 리포트 작성 기사), 부 = 동행 기사(없으면 빈 값). 현황 탭 기사별 실적과 같은 기준 */
export const leadOf = (r: Request) => r.assignee_name || r.record?.worker_name || '';
export const subOf = (r: Request) => r.assignee2_name && r.assignee2_name !== leadOf(r) ? r.assignee2_name : '';

export default function Done() {
  const { requests, loading, reload } = useRequests();
  const aptNames = useAptNames();
  const off = (r: Request) => isOffBooks(r, aptNames);   // 39차: 미등록 단지 수동 추가 건 = 통계 제외
  const { toast, confirm } = useUi();
  const [q, setQ] = useState('');
  const [apt, setApt] = useState('');
  const [month, setMonth] = useState('');
  const [sort, setSort] = useState<Sort>('work_desc');   // 29차: 기본 = 시공일 최근순
  const [editId, setEditId] = useState<string | null>(null);   // 36차: 수정 창이 열린 완료 건
  const editR = editId ? requests.find(r => r.id === editId) ?? null : null;
  const done = useMemo(() => requests.filter(r => r.status === '완료' && !r.deleted_at), [requests]);
  const apts = useMemo(() => [...new Set(done.map(r => aptOf(r.addr)).filter(Boolean))].sort(), [done]);
  const months = useMemo(() => [...new Set(done.map(monthOf))].sort().reverse(), [done]);
  const shown = useMemo(() => {
    const qq = q.trim().toLowerCase(); const qd = qq.replace(/\D/g, '');
    let L = done;
    if (apt) L = L.filter(r => aptOf(r.addr) === apt);
    if (month) L = L.filter(r => monthOf(r) === month);
    if (qq) L = L.filter(r => [r.addr, r.phone, r.assignee_name ?? '', r.assignee2_name ?? '', r.record?.worker_name ?? '', r.extras, r.record?.memo ?? '', off(r) ? '통계 제외 미등록' : ''].join(' ').toLowerCase().includes(qq) || (qd.length >= 3 && r.phone.replace(/\D/g, '').includes(qd)));
    const stamp = (r: Request) => r.completed_at ?? r.updated_at;
    if (sort.startsWith('work')) {
      // 39차(사용자 확정): 시공일 + 시공 시간대 + 완료 처리 시각을 한 방향으로 — 최신순이면 12시 건이 9시 건보다 위
      const dir = sort.endsWith('asc') ? 1 : -1;
      return [...L].sort((a, b) => dir * (workDay(a).localeCompare(workDay(b)) || workTime(a).localeCompare(workTime(b)) || stamp(a).localeCompare(stamp(b))));
    }
    return [...L].sort((a, b) => sort.endsWith('asc') ? stamp(a).localeCompare(stamp(b)) : stamp(b).localeCompare(stamp(a)));
  }, [done, q, apt, month, sort, aptNames]);   // eslint-disable-line react-hooks/exhaustive-deps
  const pg = usePaging(shown, q + apt + month + sort);
  // 39차: 미등록 단지 수동 추가 건은 표에는 보이지만 매출 합계에는 넣지 않음
  const privCount = shown.filter(off).length;
  const sales = shown.filter(r => !off(r)).reduce((s, r) => s + priceOf(r), 0);
  const [adding, setAdding] = useState(false);   // 38차: 완료 기록 추가 창

  /** 앱 목록에서만 삭제(소프트 삭제) — 구글 시공 기록 시트·드라이브 리포트는 그대로 남음 */
  async function del(r: Request) {
    if (!await confirm(`${r.addr} 완료 건을 앱 목록에서 삭제할까요?\n구글 시공 기록 시트와 드라이브 리포트는 그대로 남고, 현황 대시보드의 매출·시공 건수에서는 빠집니다.`, '삭제')) return;
    try { await api.deleteRequest(r.id); await reload(); toast('완료 건을 삭제했습니다'); }
    catch (e) { toast('삭제 실패: ' + (e as Error).message); }
  }

  /** CSV 내려받기 — 지금 걸러진 목록 전체(엑셀용 BOM 포함) */
  function csv() {
    const head = ['완료일', '시공일', '주소', '연락처', '정 기사', '부 기사', '리포트 작성 기사', '작성 기사 연락처', '평형', '가격(원)', '수도 세정전 NTU', '수도 세정후 NTU', '난방 세정전 NTU', '난방 세정후 NTU', '준공연도', '배관 재질', '비고', '작업 전 체크', '작업 후 체크', '리포트 폴더', 'PDF', '구분', '신청 ID'];
    const rows = shown.map(r => [fmtTs(r.completed_at ?? r.updated_at), r.record?.work_date ?? '', r.addr, r.phone, leadOf(r), subOf(r), r.record?.worker_name ?? '', r.record?.worker_phone ?? '', sizeOf(r), priceOf(r) || '',
      r.record?.s_dirty ?? '', r.record?.s_clean ?? '', r.record?.h_dirty ?? '', r.record?.h_clean ?? '', r.record?.completion_year ?? '', r.record?.pipe_material ?? '', r.record?.memo ?? '',
      r.checklist?.pre?.done_at ? fmtTs(r.checklist.pre.done_at) : '', r.checklist?.post?.done_at ? fmtTs(r.checklist.post.done_at) : '', r.report_url ?? '', r.record?.pdf_url ?? '', off(r) ? '통계 제외(미등록 단지 수동 추가)' : '통계 반영', r.id]);
    const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const text = '﻿' + [head, ...rows].map(r => r.map(esc).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = `시공기록_${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <section className="done">
      <div className="stats-head">
        <div><h2>완료 기록</h2><p>완료 처리된 시공 건 {done.length}건 · 구글 시공 기록 시트와 같은 내용</p></div>
        <div className="stats-tools"><button className="btn sm" onClick={() => setAdding(true)}>＋ 기록 추가</button><button className="btn sm ghost" onClick={csv} disabled={!shown.length}>CSV 내려받기 ({shown.length}건)</button></div>
      </div>
      <div className="toolbar">
        <input className="search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="검색: 동·호수, 연락처, 기사, 비고" aria-label="완료 검색" />
        <select value={apt} onChange={e => setApt(e.target.value)} aria-label="단지"><option value="">전체 단지</option>{apts.map(a => <option key={a} value={a}>{a}</option>)}</select>
        <select value={month} onChange={e => setMonth(e.target.value)} aria-label="완료 월"><option value="">전체 기간</option>{months.map(m => <option key={m} value={m}>{m.replace('-', '년 ')}월</option>)}</select>
        <select value={sort} onChange={e => setSort(e.target.value as Sort)} aria-label="정렬">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      <div className="reqsum"><span className="note" style={{ margin: 0 }}>{shown.length}건 · 매출 {won(sales)}{privCount > 0 && ` · 미등록 단지 수동 추가 ${privCount}건은 매출·통계에서 제외`}</span></div>
      <div className="chart table-card" style={{ marginTop: 8 }}>
        <div className="tablewrap">
          <table className="recent donetbl">
            <thead><tr>
              <th>완료일</th><th>시공일</th><th>주소</th><th>연락처</th><th>기사</th><th>평형</th><th className="num">가격</th>
              <th>수도 NTU<br /><small>세정 전 → 후</small></th><th>난방 NTU<br /><small>세정 전 → 후</small></th><th>재질</th><th>준공</th><th>체크</th><th>비고</th><th>리포트</th><th></th>
            </tr></thead>
            <tbody>
              {loading && !done.length && <tr><td colSpan={15} className="empty small">불러오는 중…</td></tr>}
              {!loading && !shown.length && <tr><td colSpan={15} className="empty small">{done.length ? '조건에 맞는 완료 건이 없습니다' : '완료된 시공 건이 아직 없습니다'}</td></tr>}
              {pg.items.map(r => (
                <tr key={r.id}>
                  <td>{fmtTs(r.completed_at ?? r.updated_at).slice(2, 16)}</td>
                  <td>{r.record?.work_date ?? '—'}</td>
                  <td className="addr">{r.addr}{off(r) && <span className="ptag" title="등록되지 않은 단지를 수동으로 추가한 건 — 현황·매출·기사 실적에서 제외">통계 제외</span>}</td>
                  <td>{r.phone ? <a href={'tel:' + r.phone.replace(/\D/g, '')}>{r.phone}</a> : '—'}</td>
                  <td className="team">{leadOf(r) ? <><span><em>정</em>{leadOf(r)}</span>{subOf(r) && <span><em>부</em>{subOf(r)}</span>}</> : '—'}</td>
                  <td>{sizeOf(r) || '—'}</td>
                  <td className="num">{priceOf(r) ? won(priceOf(r)) : '—'}</td>
                  <td className="num">{ntu(r.record?.s_dirty, r.record?.s_clean)}</td>
                  <td className="num">{ntu(r.record?.h_dirty, r.record?.h_clean)}</td>
                  <td>{r.record?.pipe_material || '—'}</td>
                  <td>{r.record?.completion_year ? r.record.completion_year + '년' : '—'}</td>
                  <td className="chk">{r.checklist?.pre ? <span className="ok" title={'작업 전 ' + fmtTs(r.checklist.pre.done_at)}>전</span> : <span className="no">전</span>}{r.checklist?.post ? <span className="ok" title={'작업 후 ' + fmtTs(r.checklist.post.done_at)}>후</span> : <span className="no">후</span>}</td>
                  <td className="memo" title={r.record?.memo ?? ''}>{r.record?.memo || '—'}</td>
                  <td className="links">{r.report_url && <a href={r.report_url} target="_blank" rel="noreferrer">폴더</a>}{r.record?.pdf_url && <a href={r.record.pdf_url} target="_blank" rel="noreferrer">PDF</a>}{!r.report_url && !r.record?.pdf_url && '—'}</td>
                  <td className="acts"><button type="button" className="btn sm ghost" onClick={() => setEditId(r.id)} aria-label="수정">수정</button><button type="button" className="btn sm danger" onClick={() => del(r)} aria-label="삭제">삭제</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <Pager t={pg} />
      {adding && <RecordEdit key="new" r={null} onClose={() => setAdding(false)} onSaved={async msg => { setAdding(false); await reload(); toast(msg); }} />}
      {editR && <RecordEdit key={editR.id} r={editR} offBooks={off(editR)} onClose={() => setEditId(null)} onSaved={async msg => { setEditId(null); await reload(); toast(msg); }} />}
      <p className="muted small">완료일 = 앱에서 완료 처리된 시각 · 시공일 = 리포트에 적은 날짜 · 사진·PDF 원본은 구글 드라이브 리포트 폴더에 있습니다. "수정" 은 시공일·기사(정·부)·받은 금액·탁도·재질·준공연도·비고를 고치고 구글 시공 기록 시트·PDF 도 함께 갱신할 수 있습니다(사진은 그대로) · 삭제는 앱 목록에서만 빠지고 시트·드라이브 기록은 남습니다 · "＋ 기록 추가" 는 신청·리포트 없이 완료 기록을 바로 넣습니다(구글 시트·리포트 없음). 등록되지 않은 단지를 수동으로 추가한 건은 "통계 제외" 표시가 붙고 현황·매출·기사 실적·신청 목록 숫자에 들어가지 않습니다 — 등록 단지 건은 수동 추가·수정해도 그대로 반영됩니다</p>
    </section>
  );
}
