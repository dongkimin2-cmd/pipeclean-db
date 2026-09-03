import { useEffect, useState } from 'react';
import { api } from '../api';
import { f0, f1, telHref } from '../lib/format';
import { go } from '../lib/router';
import type { Record } from '../lib/types';
import { useUi } from '../lib/ui';

export default function RecordDetail({ id, onEdit }: { id: string; onEdit: (r: Record) => void }) {
  const { toast, confirm } = useUi();
  const [r, setR] = useState<Record | null | undefined>(undefined);
  const [urls, setUrls] = useState<{ b: string | null; a: string | null }>({ b: null, a: null });

  useEffect(() => {
    api.getRecord(id).then(async rec => {
      setR(rec);
      if (rec) setUrls({ b: await api.photoUrl(rec.photo_before), a: await api.photoUrl(rec.photo_after) });
    }).catch(e => { toast('불러오기 실패: ' + e.message); setR(null); });
  }, [id, toast]);

  if (r === undefined) return <div className="loading">불러오는 중…</div>;
  if (r === null) return <div className="empty"><b>기록을 찾을 수 없습니다</b><button className="btn sm ghost" onClick={() => go('/records')}>목록으로</button></div>;

  async function del() {
    if (!r || !await confirm(`${r.addr} 기록을 삭제할까요? 사진도 함께 지워집니다.`)) return;
    try { await api.deleteRecord(r.id); toast('삭제되었습니다'); go('/records'); }
    catch (e) { toast('삭제 실패: ' + (e as Error).message); }
  }
  const mono = { fontFamily: 'var(--mono)', fontWeight: 600 } as const;

  return (
    <section className="detail">
      <div className="card">
        <dl className="kv">
          <dt>시공 날짜</dt><dd>{r.work_date}</dd>
          <dt>주소</dt><dd>{r.addr}</dd>
          <dt>시공기사</dt><dd>{r.worker_name || '—'}</dd>
          {(r.client_name || r.client_phone) && <><dt>신청자</dt><dd>{r.client_name || '—'}{r.client_phone && <> · <a href={telHref(r.client_phone)} style={{ color: 'var(--navy)', ...mono, textDecoration: 'none' }}>{r.client_phone}</a></>}</dd></>}
          <dt>시공 전</dt><dd style={{ color: 'var(--before)', ...mono }}>{f1(r.before_ntu)} NTU</dd>
          <dt>시공 후</dt><dd style={{ color: 'var(--after)', ...mono }}>{f1(r.after_ntu)} NTU</dd>
          <dt>감소율</dt><dd style={mono}>{r.pct === null ? '—' : f1(r.pct) + '%'}</dd>
          <dt>유량 전/후</dt><dd style={{ fontFamily: 'var(--mono)' }}>{f1(r.q_before)} / {f1(r.q_after)} L/min</dd>
          <dt>통수능 회복</dt><dd style={mono}>{r.flow_rec === null ? '—' : f0(r.flow_rec) + '%'}</dd>
          {r.memo && <><dt>비고</dt><dd>{r.memo}</dd></>}
          <dt>저장 시각</dt><dd style={{ fontSize: 13, color: 'var(--mute)' }}>{new Date(r.created_at).toLocaleString('ko-KR')}</dd>
        </dl>
        <div className="photos" style={{ marginTop: 14 }}>
          <div className="ph">{urls.b ? <><img src={urls.b} alt="시공 전 사진" onClick={() => window.open(urls.b!, '_blank')} /><span className="tag-b">시공 전</span></> : <button className="add" disabled>사진 없음</button>}</div>
          <div className="ph">{urls.a ? <><img src={urls.a} alt="시공 후 사진" onClick={() => window.open(urls.a!, '_blank')} /><span className="tag-a">시공 후</span></> : <button className="add" disabled>사진 없음</button>}</div>
        </div>
      </div>
      <div className="row">
        <button className="btn ghost" onClick={() => go('/records')}>목록</button>
        <button className="btn ghost" onClick={() => onEdit(r)}>수정</button>
        <button className="btn danger" onClick={del}>삭제</button>
      </div>
    </section>
  );
}
