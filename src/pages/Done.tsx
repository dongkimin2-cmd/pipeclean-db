/** 관리자 · 완료 기록(#/done) — 완료 처리된 시공 건 전부를 표로(구글 '시공 기록' 시트와 같은 열 구성).
 *  36차: 행의 "수정" → components/RecordEdit(앱 기록 + 구글 시트·PDF 갱신)
 *  검색(주소·연락처·기사 정·부) · 단지 · 완료 월 · 정렬 · 20건 페이지 · CSV 내려받기. 리포트 폴더/PDF 는 구글 드라이브 링크 */
import { useMemo, useState } from 'react';
import { api } from '../api';
import { Pager, usePaging, aptOf } from '../components/ListTools';
import RecordEdit from '../components/RecordEdit';
import { useRequests } from '../lib/data';
import { f1, fmtTs } from '../lib/format';
import type { Request } from '../lib/types';
import { useUi } from '../lib/ui';
import { priceOf, won } from './Stats';

type Sort = 'done_desc' | 'done_asc' | 'work_desc' | 'work_asc';
const SORTS: [Sort, string][] = [['work_desc', '시공일 최신순'], ['work_asc', '시공일 오래된순'], ['done_desc', '완료일 최신순'], ['done_asc', '완료일 오래된순']];
const sizeOf = (r: Request) => (/(\d+\s*평형)/.exec(r.extras)?.[1]) ?? '';
const ntu = (d: number | null | undefined, c: number | null | undefined) => (d === null || d === undefined) && (c === null || c === undefined) ? '—' : `${f1(d)} → ${f1(c)}`;
const monthOf = (r: Request) => (r.completed_at ?? r.updated_at).slice(0, 7);
/** 35차: 기사 칸은 출동 팀(정·부) — 정 = 배정된 대표 기사(없으면 리포트 작성 기사), 부 = 동행 기사(없으면 빈 값). 현황 탭 기사별 실적과 같은 기준 */
const leadOf = (r: Request) => r.assignee_name || r.record?.worker_name || '';
const subOf = (r: Request) => r.assignee2_name && r.assignee2_name !== leadOf(r) ? r.assignee2_name : '';

export default function Done() {
  const { requests, loading, reload } = useRequests();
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
    if (qq) L = L.filter(r => [r.addr, r.phone, r.assignee_name ?? '', r.assignee2_name ?? '', r.record?.worker_name ?? '', r.extras, r.record?.memo ?? ''].join(' ').toLowerCase().includes(qq) || (qd.length >= 3 && r.phone.replace(/\D/g, '').includes(qd)));
    const key = (r: Request) => sort.startsWith('work') ? (r.record?.work_date || (r.completed_at ?? r.updated_at).slice(0, 10)) : (r.completed_at ?? r.updated_at);   // 시공일이 없으면 완료일
    return [...L].sort((a, b) => sort.endsWith('asc') ? key(a).localeCompare(key(b)) : key(b).localeCompare(key(a)));
  }, [done, q, apt, month, sort]);
  const pg = usePaging(shown, q + apt + month + sort);
  const sales = shown.reduce((s, r) => s + priceOf(r), 0);

  /** 앱 목록에서만 삭제(소프트 삭제) — 구글 시공 기록 시트·드라이브 리포트는 그대로 남음 */
  async function del(r: Request) {
    if (!await confirm(`${r.addr} 완료 건을 앱 목록에서 삭제할까요?\n구글 시공 기록 시트와 드라이브 리포트는 그대로 남고, 현황 대시보드의 매출·시공 건수에서는 빠집니다.`, '삭제')) return;
    try { await api.deleteRequest(r.id); await reload(); toast('완료 건을 삭제했습니다'); }
    catch (e) { toast('삭제 실패: ' + (e as Error).message); }
  }

  /** CSV 내려받기 — 지금 걸러진 목록 전체(엑셀용 BOM 포함) */
  function csv() {
    const head = ['완료일', '시공일', '주소', '연락처', '정 기사', '부 기사', '리포트 작성 기사', '작성 기사 연락처', '평형', '가격(원)', '수도 세정전 NTU', '수도 세정후 NTU', '난방 세정전 NTU', '난방 세정후 NTU', '준공연도', '배관 재질', '비고', '작업 전 체크', '작업 후 체크', '리포트 폴더', 'PDF', '신청 ID'];
    const rows = shown.map(r => [fmtTs(r.completed_at ?? r.updated_at), r.record?.work_date ?? '', r.addr, r.phone, leadOf(r), subOf(r), r.record?.worker_name ?? '', r.record?.worker_phone ?? '', sizeOf(r), priceOf(r) || '',
      r.record?.s_dirty ?? '', r.record?.s_clean ?? '', r.record?.h_dirty ?? '', r.record?.h_clean ?? '', r.record?.completion_year ?? '', r.record?.pipe_material ?? '', r.record?.memo ?? '',
      r.checklist?.pre?.done_at ? fmtTs(r.checklist.pre.done_at) : '', r.checklist?.post?.done_at ? fmtTs(r.checklist.post.done_at) : '', r.report_url ?? '', r.record?.pdf_url ?? '', r.id]);
    const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const text = '﻿' + [head, ...rows].map(r => r.map(esc).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = `시공기록_${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <section className="done">
      <div className="stats-head">
        <div><h2>완료 기록</h2><p>완료 처리된 시공 건 {done.length}건 · 구글 시공 기록 시트와 같은 내용</p></div>
        <div className="stats-tools"><button className="btn sm ghost" onClick={csv} disabled={!shown.length}>CSV 내려받기 ({shown.length}건)</button></div>
      </div>
      <div className="toolbar">
        <input className="search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="검색: 동·호수, 연락처, 기사, 비고" aria-label="완료 검색" />
        <select value={apt} onChange={e => setApt(e.target.value)} aria-label="단지"><option value="">전체 단지</option>{apts.map(a => <option key={a} value={a}>{a}</option>)}</select>
        <select value={month} onChange={e => setMonth(e.target.value)} aria-label="완료 월"><option value="">전체 기간</option>{months.map(m => <option key={m} value={m}>{m.replace('-', '년 ')}월</option>)}</select>
        <select value={sort} onChange={e => setSort(e.target.value as Sort)} aria-label="정렬">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      <div className="reqsum"><span className="note" style={{ margin: 0 }}>{shown.length}건 · 매출 {won(sales)}</span></div>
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
                  <td className="addr">{r.addr}</td>
                  <td><a href={'tel:' + r.phone.replace(/\D/g, '')}>{r.phone}</a></td>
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
      {editR && <RecordEdit key={editR.id} r={editR} onClose={() => setEditId(null)} onSaved={async msg => { setEditId(null); await reload(); toast(msg); }} />}
      <p className="muted small">완료일 = 앱에서 완료 처리된 시각 · 시공일 = 리포트에 적은 날짜 · 사진·PDF 원본은 구글 드라이브 리포트 폴더에 있습니다. "수정" 은 시공일·기사(정·부)·받은 금액·탁도·재질·준공연도·비고를 고치고 구글 시공 기록 시트·PDF 도 함께 갱신할 수 있습니다(사진은 그대로) · 삭제는 앱 목록에서만 빠지고 시트·드라이브 기록은 남습니다</p>
    </section>
  );
}
