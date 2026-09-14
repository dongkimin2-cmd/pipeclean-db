import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { useRequests } from '../lib/data';
import { googleEnabled, syncRequests, toRow } from '../lib/google';
import type { Apartment } from '../lib/types';
import { useUi } from '../lib/ui';

/** 관리자: 단지(아파트) 목록 관리 + 구글 신청 목록 시트 동기화 */
export default function Settings() {
  const { toast, confirm } = useUi();
  const { requests } = useRequests();
  const [list, setList] = useState<Apartment[] | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const load = () => api.adminListApartments().then(setList).catch(e => toast('단지 목록 불러오기 실패: ' + e.message));
  useEffect(() => { load(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, []);

  async function add(e: FormEvent) {
    e.preventDefault();
    const n = name.replace(/\s+/g, ' ').trim();
    if (n.length < 2) return toast('단지 이름을 입력하세요');
    setBusy(true);
    try { await api.addApartment(n); setName(''); toast('단지를 추가했습니다'); await load(); }
    catch (ex) { toast('추가 실패: ' + (ex as Error).message); }
    finally { setBusy(false); }
  }
  async function toggle(a: Apartment) {
    if (a.active && !await confirm(`"${a.name}" 접수를 중지할까요? 신청 페이지 목록에서 사라집니다 (기존 신청은 유지)`, '중지')) return;
    try { await api.setApartment(a.id, { active: !a.active }); toast(a.active ? '접수를 중지했습니다' : '접수를 다시 받습니다'); await load(); }
    catch (ex) { toast('실패: ' + (ex as Error).message); }
  }
  async function syncAll() {
    if (!await confirm(`앱의 신청 ${requests.length}건을 구글 '배관세정 신청 목록' 시트에 다시 보낼까요? (같은 건은 덮어쓰고 없는 건은 추가)`, '동기화')) return;
    setSyncing(true);
    try {
      const res = await syncRequests(requests.map(r => toRow(r)), true);
      toast(`시트 동기화 완료 — 추가 ${res.added ?? 0}건 · 갱신 ${res.updated ?? 0}건`);
    } catch (ex) { toast('동기화 실패: ' + (ex as Error).message); }
    finally { setSyncing(false); }
  }

  return (
    <section>
      <div className="card">
        <h3 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--deep)' }}>단지(아파트) 목록</h3>
        <p className="note" style={{ margin: '0 0 12px' }}>신청 페이지에서 고객이 고르는 아파트입니다. 단지가 하나면 자동으로 선택됩니다. 이름은 주소 앞에 그대로 붙으니(예: "인덕원센트럴자이아파트 103동 804호") 정확한 단지명을 적어 주세요.</p>
        <form className="row" onSubmit={add} style={{ marginBottom: 12 }}>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="새 단지 이름 (예: ○○아파트)" />
          <button className="btn sm" type="submit" disabled={busy}>추가</button>
        </form>
        {!list ? <div className="loading">불러오는 중…</div>
          : !list.length ? <div className="empty"><b>등록된 단지가 없습니다</b>위에서 단지를 추가하세요.</div>
          : list.map(a => (
            <div key={a.id} className={'tech' + (a.active ? '' : ' wait')}>
              <div style={{ flex: 1 }}>
                <div className="tname">{a.name}</div>
                <div className="note" style={{ marginTop: 2 }}>{a.active ? '접수 중' : '접수 중지'}</div>
              </div>
              <button className={'btn sm ' + (a.active ? 'ghost' : '')} onClick={() => toggle(a)}>{a.active ? '중지' : '다시 받기'}</button>
            </div>
          ))}
      </div>

      <div className="card">
        <h3 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--deep)' }}>구글 신청 목록 시트</h3>
        <p className="note" style={{ margin: '0 0 12px' }}>신청이 접수·수정·출동·완료·삭제될 때마다 드라이브의 "배관세정 신청 목록" 시트에 자동 반영됩니다. 빠진 건이 있으면 아래 버튼으로 전체를 다시 보냅니다.</p>
        <button className="btn sm" onClick={syncAll} disabled={syncing || !googleEnabled}>{syncing ? '보내는 중…' : `시트 동기화 (${requests.length}건)`}</button>
        {!googleEnabled && <p className="note">구글 연동(VITE_CAL_WEBHOOK_URL)이 설정되지 않았습니다.</p>}
      </div>
    </section>
  );
}
