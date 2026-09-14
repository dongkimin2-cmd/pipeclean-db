import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { Pager, usePaging } from '../components/ListTools';
import { useRequests } from '../lib/data';
import { googleEnabled, syncRequests, toRow } from '../lib/google';
import { sizeLabel, type Apartment, type SizeOption } from '../lib/types';
import { useUi } from '../lib/ui';

/** 관리자: 단지(아파트) 목록·단지별 평형·가격 관리 + 구글 신청 목록 시트 동기화 */
export default function Settings() {
  const { toast, confirm } = useUi();
  const { requests } = useRequests();
  const [list, setList] = useState<Apartment[] | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);   // 평형·가격 편집 중인 단지
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'off' | 'nosize'>('all');
  const [sort, setSort] = useState<'order' | 'name' | 'new'>('order');
  const qq = q.trim().toLowerCase();
  const shown = (list ?? [])
    .filter(a => filter === 'all' ? true : filter === 'active' ? a.active : filter === 'off' ? !a.active : !a.sizes.length)
    .filter(a => !qq || a.name.toLowerCase().includes(qq))
    .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'ko') : sort === 'new' ? b.created_at.localeCompare(a.created_at) : (a.sort - b.sort) || a.name.localeCompare(b.name, 'ko'));
  const pg = usePaging(shown, q + filter + sort);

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
  async function remove(a: Apartment) {
    if (a.active) return toast('접수를 먼저 중지한 뒤 삭제할 수 있습니다');
    if (!await confirm(`"${a.name}" 단지를 삭제할까요? 이미 접수된 신청은 그대로 남지만, 그 신청을 수정할 때는 단지를 다시 골라야 합니다.`, '삭제')) return;
    try { await api.deleteApartment(a.id); toast('단지를 삭제했습니다'); await load(); }
    catch (ex) { toast('삭제 실패: ' + (ex as Error).message); }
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
        <p className="note" style={{ margin: '0 0 12px' }}>신청 페이지에서 고객이 고르는 아파트입니다. 단지가 하나면 자동으로 선택됩니다. 삭제는 접수를 중지한 단지만 할 수 있습니다. 이름은 주소 앞에 그대로 붙고 지도 검색어로도 쓰이니 정확한 단지명을 적어 주세요.</p>
        <form className="row" onSubmit={add} style={{ marginBottom: 12 }}>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="새 단지 이름" />
          <button className="btn sm" type="submit" disabled={busy}>추가</button>
        </form>
        {list && list.length > 0 && (
          <div className="toolbar">
            <input className="search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="검색: 단지 이름" aria-label="단지 검색" />
            <select value={filter} onChange={e => setFilter(e.target.value as typeof filter)} aria-label="단지 필터">
              <option value="all">전체 ({list.length})</option><option value="active">접수 중</option><option value="off">접수 중지</option><option value="nosize">평형·가격 미등록</option>
            </select>
            <select value={sort} onChange={e => setSort(e.target.value as typeof sort)} aria-label="단지 정렬">
              <option value="order">등록순</option><option value="name">이름순</option><option value="new">최근 추가순</option>
            </select>
          </div>)}
        {!list ? <div className="loading">불러오는 중…</div>
          : !list.length ? <div className="empty"><b>등록된 단지가 없습니다</b>위에서 단지를 추가하세요.</div>
          : !shown.length ? <div className="empty"><b>조건에 맞는 단지가 없습니다</b>검색어나 필터를 바꿔 보세요.</div>
          : pg.items.map(a => (
            <div key={a.id} className={'tech' + (a.active ? '' : ' wait')}>
              <div style={{ flex: 1 }}>
                <div className="tname">{a.name}</div>
                <div className="note" style={{ marginTop: 2 }}>{a.active ? '접수 중' : '접수 중지'}{!a.sizes.length && ' · 평형·가격 미등록(접수 불가)'}</div>
              </div>
              <button className={'btn sm ' + (a.sizes.length ? 'ghost' : '')} onClick={() => setOpenId(openId === a.id ? null : a.id)}>{openId === a.id ? '닫기' : a.sizes.length ? `평형·가격 (${a.sizes.length})` : '평형·가격 등록'}</button>
              <button className={'btn sm ' + (a.active ? 'ghost' : '')} onClick={() => toggle(a)}>{a.active ? '중지' : '다시 받기'}</button>
              {!a.active && <button className="btn sm danger" onClick={() => remove(a)} aria-label="삭제">삭제</button>}
            </div>
          )).flatMap((el, i) => pg.items[i].id === openId ? [el, <SizesEditor key={'s' + pg.items[i].id} a={pg.items[i]} onSaved={async () => { await load(); }} />] : [el])}
        {list && <Pager t={pg} />}
      </div>

      <div className="card">
        <h3 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--deep)' }}>구글 신청 목록 시트</h3>
        <p className="note" style={{ margin: '0 0 12px' }}>신청이 접수·수정·출동·완료·삭제될 때마다 드라이브의 "배관세정 신청 목록" 시트에 자동 반영되고, 완료되거나 삭제되면 그 행은 시트에서 지워집니다(완료 건은 시공 기록 시트에서 관리). 빠진 건이 있으면 아래 버튼으로 전체를 다시 보냅니다.</p>
        <button className="btn sm" onClick={syncAll} disabled={syncing || !googleEnabled}>{syncing ? '보내는 중…' : `시트 동기화 (${requests.length}건)`}</button>
        {!googleEnabled && <p className="note">구글 연동(VITE_CAL_WEBHOOK_URL)이 설정되지 않았습니다.</p>}
      </div>
    </section>
  );
}

/** 단지 하나의 평형·가격 목록 편집 — 저장하면 신청 페이지의 선택지가 바로 바뀜 */
function SizesEditor({ a, onSaved }: { a: Apartment; onSaved: () => Promise<void> }) {
  const { toast, confirm } = useUi();
  // 편집 칸에는 숫자만 (평형 "25", 가격 "300000"). 저장할 때 "25평형" + 숫자 가격으로
  const [rows, setRows] = useState<{ size: string; price: string }[]>(a.sizes.map(o => ({ size: o.size.replace(/\D/g, ''), price: String(o.price) })));
  const [busy, setBusy] = useState(false);
  const set = (i: number, k: 'size' | 'price', v: string) => { const d = v.replace(/\D/g, ''); setRows(rows.map((r, j) => j === i ? { ...r, [k]: d } : r)); };
  const add = () => setRows([...rows, { size: '', price: '' }]);
  const del = async (i: number) => { if (rows[i].size || rows[i].price) { if (!await confirm(`"${rows[i].size || '이 줄'}" 을 지울까요?`, '삭제')) return; } setRows(rows.filter((_, j) => j !== i)); };
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= rows.length) return; const c = [...rows]; [c[i], c[j]] = [c[j], c[i]]; setRows(c); };

  async function save() {
    const out: SizeOption[] = [];
    for (const r of rows) {
      const size = r.size ? r.size + '평형' : ''; const price = Number(r.price);
      if (!r.size && !r.price) continue;   // 빈 줄은 무시
      if (!size) return toast('평형을 입력하세요 (숫자만, 예: 25)');
      if (!(price > 0)) return toast(`"${size}" 의 가격을 숫자로 입력하세요`);
      if (out.some(o => o.size === size)) return toast(`"${size}" 이 두 번 있습니다`);
      out.push({ size, price });
    }
    setBusy(true);
    try { await api.setApartment(a.id, { sizes: out }); toast(out.length ? `${a.name} 평형·가격 ${out.length}개 저장` : `${a.name} 목록 비움 — 등록 전까지 이 단지는 접수할 수 없습니다`); await onSaved(); }
    catch (ex) { toast('저장 실패: ' + (ex as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <div className="sizes-editor">
      <div className="note" style={{ marginTop: 0, marginBottom: 8 }}>{a.name} — 평형·가격 모두 숫자만 입력합니다. 신청 페이지에는 "{rows[0]?.size ? sizeLabel({ size: rows[0].size + '평형', price: Number(rows[0].price) || 0 }) : '25평형(300,000원)'}" 형식으로 표시됩니다. 목록이 비어 있으면 이 단지는 접수할 수 없습니다.</div>
      <div className="size-row size-head"><span>평형</span><span>가격 (원)</span><span /><span /><span /></div>
      {rows.map((r, i) => (
        <div key={i} className="size-row">
          <input inputMode="numeric" value={r.size} onChange={e => set(i, 'size', e.target.value)} placeholder="25" aria-label="평형" />
          <input inputMode="numeric" value={r.price ? Number(r.price).toLocaleString('ko-KR') : ''} onChange={e => set(i, 'price', e.target.value)} placeholder="300,000" aria-label="가격" />
          <button type="button" className="btn sm ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label="위로">↑</button>
          <button type="button" className="btn sm ghost" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label="아래로">↓</button>
          <button type="button" className="btn sm danger" onClick={() => del(i)} aria-label="삭제">✕</button>
        </div>
      ))}
      <div className="row" style={{ marginTop: 8 }}>
        <button type="button" className="btn sm ghost" onClick={add}>＋ 평형 추가</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn sm" onClick={save} disabled={busy}>{busy ? '저장 중…' : '평형·가격 저장'}</button>
      </div>
    </div>
  );
}
