import { useEffect, useState } from 'react';
import { api } from '../api';
import { systemResults } from '../lib/domain';
import { exportCSV, exportZIP } from '../lib/export';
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
  // 계통별 기준 충족 현황
  const sAll = all.filter(r => r.s_clean !== null), sPass = sAll.filter(r => Number(r.s_clean) <= 0.5);
  const hAll = all.filter(r => r.h_clean !== null), hPass = hAll.filter(r => Number(r.h_clean) <= 10);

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
        <div className="m"><div className="k">수도 목표 달성</div><div className="v">{sAll.length ? <>{sPass.length}<small>/{sAll.length}건</small></> : '—'}</div></div>
        <div className="m"><div className="k">난방 기준 충족</div><div className="v">{hAll.length ? <>{hPass.length}<small>/{hAll.length}건</small></> : '—'}</div></div>
      </div>
      <div className="row" style={{ marginBottom: 10 }}>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="주소·기사·신청자 검색" style={{ flex: 1, fontSize: 16, padding: '9px 12px' }} />
        <button className="btn sm ghost" onClick={() => all.length ? exportCSV(all) : toast('내보낼 기록이 없습니다')}>CSV</button>
        <button className="btn sm ghost" onClick={zip} disabled={!!zipping}>{zipping ?? <>ZIP<span className="ziphint">·사진</span></>}</button>
      </div>
      {records === null && <div className="loading">불러오는 중…</div>}
      {records !== null && !L.length && <div className="empty"><b>{all.length ? '검색 결과가 없습니다' : '아직 기록이 없습니다'}</b>{all.length ? '' : '입력 탭에서 첫 시공을 기록하세요.'}</div>}
      {L.map(r => (
        <button key={r.id} className="rec" onClick={() => go('/records/' + r.id)}>
          <div>
            <div className="r-addr">{r.addr}</div>
            <div className="r-meta">{r.work_date}{r.pipe_material && <> · <span className="w">{r.pipe_material}</span></>}{r.worker_name && <> · <span className="w">{r.worker_name}</span></>}{r.client_name && <> · <span className="w">{r.client_name}</span></>}</div>
          </div>
          <div className="r-sys">
            {systemResults(r).map(res => (
              <span key={res.key} className="spill">{res.key === 's' ? '수도' : '난방'} <b>{res.dirty.toLocaleString()} → {res.clean}</b>
                <span className={res.pass ? 'ok' : 'bad'}>{res.pass ? '달성' : '재세척'}</span></span>
            ))}
          </div>
        </button>
      ))}
    </section>
  );
}
