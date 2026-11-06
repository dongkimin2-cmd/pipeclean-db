/** 기사 · 완료 목록(#/mydone, 41차) — **내가 정 또는 부로 완료한 건만** 모아 보는 목록(읽기 전용). 관리자의 전체 완료 기록은 #/done.
 *  시공일 최신순(같은 날은 늦은 시간대가 위 — 완료 기록과 같은 기준) · 검색(주소·연락처·함께 간 기사·비고) · 시공 월 · 20건 페이지.
 *  행을 누르면 세부(팀·평형·받은 금액·탁도·재질·비고·리포트 링크). 수정·삭제는 관리자만(완료 기록 탭) */
import { useMemo, useState } from 'react';
import { Pager, usePaging } from '../components/ListTools';
import { MapLink } from '../components/RequestCard';
import { useMe } from '../lib/auth';
import { useRequests } from '../lib/data';
import { dow, fmtTs, today } from '../lib/format';
import { priceOfRequest, type Request } from '../lib/types';
import { leadOf, ntu, sizeOf, subOf, workDay, workTime } from './Done';

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const stamp = (r: Request) => r.completed_at ?? r.updated_at;

export default function MyDone() {
  const me = useMe();
  const { requests, loading, reload } = useRequests();
  const [q, setQ] = useState('');
  const [month, setMonth] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  // 내가 정·부로 들어간 완료 건 (정이 비어 있는 옛 건은 리포트 작성 기사 이름으로)
  const mine = useMemo(() => requests.filter(r => r.status === '완료' && !r.deleted_at
    && (r.assignee_id === me.id || r.assignee2_id === me.id || (!r.assignee_id && (r.assignee_name === me.name || r.record?.worker_name === me.name)))), [requests, me.id, me.name]);
  const months = useMemo(() => [...new Set(mine.map(r => workDay(r).slice(0, 7)))].sort().reverse(), [mine]);
  const shown = useMemo(() => {
    const qq = q.trim().toLowerCase(); const qd = qq.replace(/\D/g, '');
    let L = mine;
    if (month) L = L.filter(r => workDay(r).slice(0, 7) === month);
    if (qq) L = L.filter(r => [r.addr, r.phone, r.assignee_name ?? '', r.assignee2_name ?? '', r.extras, r.record?.memo ?? ''].join(' ').toLowerCase().includes(qq) || (qd.length >= 3 && r.phone.replace(/\D/g, '').includes(qd)));
    return [...L].sort((a, b) => workDay(b).localeCompare(workDay(a)) || workTime(b).localeCompare(workTime(a)) || stamp(b).localeCompare(stamp(a)));
  }, [mine, q, month]);
  const pg = usePaging(shown, q + month);
  const thisMonth = mine.filter(r => workDay(r).slice(0, 7) === today().slice(0, 7)).length;
  const role = (r: Request) => r.assignee2_id === me.id && r.assignee_id !== me.id ? '부' : '정';

  return (
    <section className="mydone">
      <div className="stats-head">
        <div><h2>완료 목록</h2><p>내가 완료한 시공 {mine.length}건 · 이번 달 {thisMonth}건</p></div>
        <div className="stats-tools"><button className="btn sm ghost" onClick={() => reload()}>새로고침</button></div>
      </div>
      <div className="toolbar nosort">
        <input className="search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="검색: 동·호수, 연락처, 함께 간 기사" aria-label="완료 검색" />
        <select value={month} onChange={e => setMonth(e.target.value)} aria-label="시공 월"><option value="">전체 기간</option>{months.map(m => <option key={m} value={m}>{m.replace('-', '년 ')}월</option>)}</select>
      </div>
      {(q.trim() || month) && <div className="reqsum"><span className="note" style={{ margin: 0 }}>{shown.length}건 표시</span></div>}
      <div className="worklist">
        {loading && !mine.length && <div className="loading">불러오는 중…</div>}
        {!loading && !mine.length && <div className="empty"><b>완료한 건이 아직 없습니다</b>내 일정에서 작업 리포트를 저장하면 여기에 모입니다.</div>}
        {mine.length > 0 && !shown.length && <div className="empty"><b>조건에 맞는 건이 없습니다</b>검색어나 기간을 바꿔 보세요.</div>}
        {pg.items.map(r => {
          const d = workDay(r); const isOpen = open === r.id; const rec = r.record; const price = priceOfRequest(r);
          const items = r.extras.split(' · ').map(s => s.trim()).filter(s => s && !s.startsWith('메모:')).map(s => s.replace(/^평형·가격:\s*/, ''));
          return (
            <div key={r.id} className={'wjob st-완료' + (isOpen ? ' open' : '')} data-id={r.id}>
              <button type="button" className="wrow done" onClick={() => setOpen(isOpen ? null : r.id)} aria-expanded={isOpen}>
                <span className="wdate"><b>{Number(d.slice(5, 7))}/{Number(d.slice(8, 10))}</b><small>({dow(d)}) {d.slice(0, 4)}</small></span>
                <span className="waddr">{r.addr}<small><span className="pill done">완료 · {role(r)}</span>{sizeOf(r)}{subOf(r) || (role(r) === '부' && leadOf(r)) ? ` · ${role(r) === '부' ? '정 ' + leadOf(r) : '부 ' + subOf(r)}` : ''}</small></span>
                <span className="wchev" aria-hidden="true">{isOpen ? '▴' : '▾'}</span>
              </button>
              {isOpen && (
                <div className="mydetail">
                  <dl>
                    <dt>시공일</dt><dd>{d}({dow(d)}){r.wish.slice(0, 10) === d && r.wish.slice(11) ? ' ' + r.wish.slice(11) : ''}</dd>
                    <dt>출동 팀</dt><dd>{leadOf(r) ? <>정 {leadOf(r)}{subOf(r) && <> · 부 {subOf(r)}</>}</> : '—'}</dd>
                    <dt>연락처</dt><dd>{r.phone ? <a href={'tel:' + r.phone.replace(/\D/g, '')}>{r.phone}</a> : '—'}</dd>
                    <dt>신청 항목</dt><dd>{items.length ? items.join(' · ') : '—'}</dd>
                    <dt>받은 금액</dt><dd>{price ? won(price) : '—'}{price > 0 && (rec?.price ?? null) === null && <small> (신청 가격)</small>}</dd>
                    <dt>수도 NTU</dt><dd>{ntu(rec?.s_dirty, rec?.s_clean)}</dd>
                    <dt>난방 NTU</dt><dd>{ntu(rec?.h_dirty, rec?.h_clean)}</dd>
                    <dt>배관 재질</dt><dd>{rec?.pipe_material || '—'}</dd>
                    <dt>비고</dt><dd>{rec?.memo || '—'}</dd>
                    <dt>완료 처리</dt><dd>{fmtTs(stamp(r))}</dd>
                  </dl>
                  <div className="racts acts">
                    {r.report_url && <a className="btn sm ghost" style={{ textDecoration: 'none' }} href={r.report_url} target="_blank" rel="noreferrer">리포트 폴더</a>}
                    {rec?.pdf_url && <a className="btn sm ghost" style={{ textDecoration: 'none' }} href={rec.pdf_url} target="_blank" rel="noreferrer">PDF</a>}
                    <MapLink addr={r.addr} />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <Pager t={pg} />
      <p className="muted small">내가 정 또는 부로 출동해 완료한 건만 보입니다. 내용을 고쳐야 하면 관리자에게 요청하세요(완료 기록 수정은 관리자 화면에서).</p>
    </section>
  );
}
