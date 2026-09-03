import { useEffect, useState } from 'react';
import { api } from '../api';
import Grade from '../components/Grade';
import { systemResults, type SystemResult } from '../lib/domain';
import { telHref } from '../lib/format';
import { go } from '../lib/router';
import type { PhotoSlot, Record } from '../lib/types';
import { useUi } from '../lib/ui';

type Urls = Partial<{ [k in PhotoSlot]: string | null }>;

export default function RecordDetail({ id, onEdit }: { id: string; onEdit: (r: Record) => void }) {
  const { toast, confirm } = useUi();
  const [r, setR] = useState<Record | null | undefined>(undefined);
  const [urls, setUrls] = useState<Urls>({});

  useEffect(() => {
    api.getRecord(id).then(async rec => {
      setR(rec);
      if (rec) {
        const out: Urls = {};
        for (const slot of ['s_dirty', 's_clean', 'h_dirty', 'h_clean'] as PhotoSlot[])
          out[slot] = await api.photoUrl(rec[('photo_' + slot) as 'photo_s_dirty']);
        setUrls(out);
      }
    }).catch(e => { toast('불러오기 실패: ' + e.message); setR(null); });
  }, [id, toast]);

  if (r === undefined) return <div className="loading">불러오는 중…</div>;
  if (r === null) return <div className="empty"><b>기록을 찾을 수 없습니다</b><button className="btn sm ghost" onClick={() => go('/records')}>목록으로</button></div>;

  async function del() {
    if (!r || !await confirm(`${r.addr} 기록을 삭제할까요? 사진도 함께 지워집니다.`)) return;
    try { await api.deleteRecord(r.id); toast('삭제되었습니다'); go('/records'); }
    catch (e) { toast('삭제 실패: ' + (e as Error).message); }
  }

  const results = systemResults(r);
  const metaBits = [
    r.work_date,
    r.completion_year ? `준공 ${r.completion_year}년` : '',
    r.pipe_material,
    '측정: 웨이브톡(수치 기입)',
  ].filter(Boolean).join(' · ');

  return (
    <section className="detail">
      <div className="result-card">
        <h4>배관 세척 결과</h4>
        <div className="sub2">{r.addr} · {metaBits}</div>
        {results.map(res => <SysBlock key={res.key} res={res} urls={urls} />)}
        <dl className="kv" style={{ marginTop: 14 }}>
          <dt>시공기사</dt><dd>{r.worker_name || '—'}</dd>
          {(r.client_name || r.client_phone) && <><dt>신청자</dt><dd>{r.client_name || '—'}{r.client_phone && <> · <a href={telHref(r.client_phone)} style={{ color: 'var(--accent)', fontFamily: 'var(--mono)', fontWeight: 700, textDecoration: 'none' }}>{r.client_phone}</a></>}</dd></>}
          {r.memo && <><dt>비고</dt><dd>{r.memo}</dd></>}
          <dt>저장 시각</dt><dd style={{ fontSize: 13, color: 'var(--muted)' }}>{new Date(r.created_at).toLocaleString('ko-KR')}</dd>
        </dl>
        <div className="dline" style={{ marginTop: 10 }}>📅 배관 속 침적물은 시간이 지나면 다시 쌓여요. 다음 점검은 시공 2년 후인 {Number(r.work_date.slice(0, 4)) + 2}년을 권장해요.</div>
        <div className="foot-note">탁도 기준 — 수돗물 먹는물 수질기준 0.5 NTU · 난방수 권장 자율기준 10 NTU. 측정 앱 WaTalk(WaterTalk)·웨이브톡은 ㈜더웨이브톡(THE.WAVE.TALK)의 앱·회사 명칭.</div>
      </div>
      <div className="row">
        <button className="btn ghost" onClick={() => go('/records')}>목록</button>
        <button className="btn ghost" onClick={() => onEdit(r)}>수정</button>
        <button className="btn danger" onClick={del}>삭제</button>
      </div>
    </section>
  );
}

function SysBlock({ res, urls }: { res: SystemResult; urls: Urls }) {
  const dirtyUrl = urls[(res.key + '_dirty') as PhotoSlot];
  const cleanUrl = urls[(res.key + '_clean') as PhotoSlot];
  return (
    <div className="sysblock">
      <div className="syshead2">{res.name} <span className={'tag' + (res.pass ? '' : ' bad')}>{res.tag}</span></div>
      <div><Grade n={res.gradeBefore} /><span className="arrow">→</span><Grade n={res.gradeAfter} /></div>
      <div className="photos">
        <Ph url={dirtyUrl} cap="세척 전 · 녹물" />
        <Ph url={cleanUrl} cap="세척 후 · 깨끗해진 물" />
      </div>
      <div className="dline">청소 중 녹물 탁도 <b>{res.dirty.toLocaleString()}</b> → 세척 후 <b>{res.clean}</b>{res.factorLine && <> · {res.factorLine}</>}</div>
      <div className="dline">{res.verdict}</div>
    </div>
  );
}

function Ph({ url, cap }: { url: string | null | undefined; cap: string }) {
  return (
    <div className="ph">
      {url ? <><img src={url} alt={cap} onClick={() => window.open(url, '_blank')} /><div className="cap">{cap}</div></>
        : <button className="add" disabled>사진 없음</button>}
    </div>
  );
}
