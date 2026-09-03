import { useEffect, useState } from 'react';
import { api } from '../api';
import { exportCSV, exportZIP } from '../lib/export';
import { avg, f0, f1 } from '../lib/format';
import { go } from '../lib/router';
import type { Record } from '../lib/types';
import { useUi } from '../lib/ui';

export default function Records() {
  const { toast } = useUi();
  const [records, setRecords] = useState<Record[] | null>(null);
  const [q, setQ] = useState('');
  const [zipping, setZipping] = useState<string | null>(null);

  useEffect(() => { api.listRecords().then(setRecords).catch(e => { toast('불러오기 실패: ' + e.message); setRecords([]); }); }, [toast]);

  const all = records ?? [];
  const L = all.filter(r => !q || (r.addr + ' ' + r.worker_name + ' ' + r.client_name).toLowerCase().includes(q.toLowerCase()));
  const ap = avg(all.map(r => r.pct).filter((x): x is number => x !== null).map(Number));
  const af = avg(all.map(r => r.flow_rec).filter((x): x is number => x !== null).map(Number));

  async function zip() {
    if (!all.length) return toast('내보낼 기록이 없습니다');
    setZipping('사진 준비 중…');
    try { const n = await exportZIP(all, api, (d, t) => setZipping(`사진 ${d}/${t}`)); toast(`ZIP 저장 — CSV 1개 + 사진 ${n}장`); }
    catch (e) { toast('ZIP 실패: ' + (e as Error).message); }
    finally { setZipping(null); }
  }

  return (
    <section>
      <div className="summary">
        <div className="m"><div className="k">총 시공</div><div className="v">{all.length}<small>건</small></div></div>
        <div className="m"><div className="k">탁도 평균 감소율</div><div className="v b">{ap === null ? '—' : ap.toFixed(1)}<small>%</small></div></div>
        <div className="m"><div className="k">통수능 평균 회복률</div><div className="v a">{af === null ? '—' : af.toFixed(0)}<small>%</small></div></div>
      </div>
      <div className="row" style={{ marginBottom: 10 }}>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="주소·기사·신청자 검색" style={{ flex: 1, fontSize: 16, padding: '9px 12px' }} />
        <button className="btn sm ghost" onClick={() => all.length ? exportCSV(all) : toast('내보낼 기록이 없습니다')}>CSV</button>
        <button className="btn sm ghost" onClick={zip} disabled={!!zipping}>{zipping ?? <>ZIP<span className="ziphint">·사진</span></>}</button>
      </div>
      <div className="thead"><span>주소</span><span>감소율</span><span>회복률</span><span>시공일</span><span>전</span><span></span><span>후</span><span></span><span>시공기사</span></div>
      {records === null && <div className="loading">불러오는 중…</div>}
      {records !== null && !L.length && <div className="empty"><b>{all.length ? '검색 결과가 없습니다' : '아직 기록이 없습니다'}</b>{all.length ? '' : '입력 탭에서 첫 시공을 기록하세요.'}</div>}
      {L.map(r => (
        <button key={r.id} className="rec" onClick={() => go('/records/' + r.id)}>
          <span className="c-addr">{r.addr}</span>
          <span className="c-pct">{r.pct === null ? '—' : '−' + Number(r.pct).toFixed(1) + '%'}</span>
          <span className="c-date">{r.work_date}</span><span className="c-b">{f1(r.before_ntu)}</span><span className="c-arrow">→</span><span className="c-a">{f1(r.after_ntu)}</span><span className="c-unit">NTU</span>
          <span className="c-worker">{r.worker_name || '—'}</span>
          <span className="c-flow">{r.flow_rec === null ? '—' : f0(r.flow_rec) + '%'}</span>
        </button>
      ))}
    </section>
  );
}
