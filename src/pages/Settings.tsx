import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { scopeLabel, shortSlot } from '../components/DayClose';
import { TIMES } from '../components/RequestFields';
import { Pager, usePaging } from '../components/ListTools';
import { useRequests } from '../lib/data';
import { fmtWish, today } from '../lib/format';
import { useTechs, useTeams } from '../components/TeamPicker';
import { blockedDays, fmtDays, useVacations } from '../components/Vacations';
import { qrPngDataUrl, qrSvg } from '../lib/qr';
import { EMPTY_APT_INFO, HEATINGS, sizeLabels, teamExcludedFor, teamOrderFor, type Apartment, type ApartmentInfo, type ClosedDay, type SizeOption, type TeamRow } from '../lib/types';
import { useUi } from '../lib/ui';

/** 관리자: 단지(아파트) 목록·단지별 평형·가격 관리 + 접수 중지일 (41차: 단지별 담당 기사 지정은 없앰 — 기사 지정은 신청 목록에서 건마다)
 *  45차: 단지 정보에 **팀 우선순위**(자동 배정 순서) · 단지 행 "QR·링크" → 그 단지 신청 페이지 주소(#/apply?apt=단지명) QR 다운로드·링크 복사 */
export default function Settings() {
  const { toast, confirm } = useUi();
  const [list, setList] = useState<Apartment[] | null>(null);
  const tms = useTeams();   // 45차: 단지별 팀 우선순위 표시·편집용
  const [qrId, setQrId] = useState<string | null>(null);   // 45차: QR·링크 패널이 열린 단지
  const [name, setName] = useState('');
  const [info, setInfo] = useState<ApartmentInfo>(EMPTY_APT_INFO);   // 새 단지 정보(주소·세대 수·준공연도·난방·광고비)
  const [newRows, setNewRows] = useState<SizeRow[]>([{ size: '', price: '', heat: '' }]);   // 새 단지 평형·가격
  const [addOpen, setAddOpen] = useState(false);   // '단지 추가' 를 누르면 입력란이 펼쳐짐
  const [infoId, setInfoId] = useState<string | null>(null);   // 단지 정보 편집 중인 단지
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);   // 평형·가격 편집 중인 단지
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'off' | 'nosize'>('all');
  const [sort, setSort] = useState<'new' | 'old' | 'name'>('new');
  const qq = q.trim().toLowerCase();
  const shown = (list ?? [])
    .filter(a => filter === 'all' ? true : filter === 'active' ? a.active : filter === 'off' ? !a.active : !a.sizes.length)
    .filter(a => !qq || a.name.toLowerCase().includes(qq))
    .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'ko') : sort === 'old' ? a.created_at.localeCompare(b.created_at) : b.created_at.localeCompare(a.created_at));
  const pg = usePaging(shown, q + filter + sort);

  const load = () => api.adminListApartments().then(setList).catch(e => toast('단지 목록 불러오기 실패: ' + e.message));
  useEffect(() => { load(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, []);

  async function add(e: FormEvent) {
    e.preventDefault();
    const n = name.replace(/\s+/g, ' ').trim();
    if (n.length < 2) return toast('단지 이름을 입력하세요');
    const sizes = rowsToSizes(newRows); if (typeof sizes === 'string') return toast(sizes);
    if (!sizes.length) return toast('평형·가격을 하나 이상 입력하세요 (없으면 이 단지는 접수할 수 없습니다)');
    setBusy(true);
    try { await api.addApartment(n, { ...info, sizes }); setName(''); setInfo(EMPTY_APT_INFO); setNewRows([{ size: '', price: '', heat: '' }]); setAddOpen(false); toast(`단지를 추가했습니다 (평형·가격 ${sizes.length}개)`); await load(); }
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

  return (
    <section>
      <div className="card">
        <h3 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--deep)' }}>단지(아파트) 목록</h3>
        <p className="note" style={{ margin: '0 0 12px' }}>신청 페이지에서 고객이 고르는 아파트입니다. 단지가 하나면 자동으로 선택됩니다. 삭제는 접수를 중지한 단지만 할 수 있습니다. 이름은 주소 앞에 그대로 붙고 지도 검색어로도 쓰이니 정확한 단지명을 적어 주세요.</p>
        {!addOpen && <div className="row" style={{ marginBottom: 12 }}><button type="button" className="btn sm" onClick={() => setAddOpen(true)}>＋ 단지 추가</button></div>}
        {addOpen && <form className="aptform sizes-editor" onSubmit={add} style={{ margin: '0 0 12px' }}>
          <div className="note" style={{ marginTop: 0, marginBottom: 8 }}>새 단지 — 이름·정보·평형·가격을 입력하고 저장하세요. 평형·가격이 있어야 신청 페이지에 나타납니다.</div>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="새 단지 이름" aria-label="새 단지 이름" />
          <AptInfoFields v={info} onChange={setInfo} />
          <div className="note" style={{ margin: '6px 0 6px' }}>평형·가격 — 숫자만 입력합니다. 수도+난방 통합 가격은 필수, "난방만" 은 난방배관만 따로 받을 때만 적습니다(비우면 신청 페이지에 통합 가격 하나만).</div>
          <SizeRows rows={newRows} setRows={setNewRows} />
          <div className="acts" style={{ marginTop: 10 }}>
            <button type="button" className="btn sm ghost" onClick={() => setAddOpen(false)} disabled={busy}>취소</button>
            <button className="btn sm" type="submit" disabled={busy}>{busy ? '저장 중…' : '단지 저장'}</button>
          </div>
        </form>}
        {list && list.length > 0 && (
          <div className="toolbar">
            <input className="search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="검색: 단지 이름" aria-label="단지 검색" />
            <select value={filter} onChange={e => setFilter(e.target.value as typeof filter)} aria-label="단지 필터">
              <option value="all">전체 ({list.length})</option><option value="active">접수 중</option><option value="off">접수 중지</option><option value="nosize">평형·가격 미등록</option>
            </select>
            <select value={sort} onChange={e => setSort(e.target.value as typeof sort)} aria-label="단지 정렬">
              <option value="new">등록 최신순</option><option value="old">등록 오래된순</option><option value="name">이름순</option>
            </select>
          </div>)}
        {!list ? <div className="loading">불러오는 중…</div>
          : !list.length ? <div className="empty"><b>등록된 단지가 없습니다</b>위에서 단지를 추가하세요.</div>
          : !shown.length ? <div className="empty"><b>조건에 맞는 단지가 없습니다</b>검색어나 필터를 바꿔 보세요.</div>
          : pg.items.map(a => (
            <div key={a.id} className={'tech' + (a.active ? '' : ' wait')}>
              <div className="tinfo">
                <div className="tname">{a.name}</div>
                <div className="note" style={{ marginTop: 2 }}>{a.active ? '접수 중' : '접수 중지'}{!a.sizes.length && ' · 평형·가격 미등록(접수 불가)'}</div>
                <div className="note aptmeta">{aptMeta(a)}</div>
                {tms.teams.length > 0 && <div className="note aptteams">{teamsLine(a, tms.teams)}</div>}
              </div>
              <div className="acts">
              <button className={'btn sm ghost qrbtn' + (qrId === a.id ? ' on' : '')} onClick={() => { setQrId(qrId === a.id ? null : a.id); setInfoId(null); setOpenId(null); }} aria-expanded={qrId === a.id}>{qrId === a.id ? '닫기' : 'QR·링크'}</button>
              <button className="btn sm ghost" onClick={() => { setInfoId(infoId === a.id ? null : a.id); setOpenId(null); setQrId(null); }}>{infoId === a.id ? '닫기' : '단지 정보'}</button>
              <button className={'btn sm ' + (a.sizes.length ? 'ghost' : '')} onClick={() => { setOpenId(openId === a.id ? null : a.id); setInfoId(null); setQrId(null); }}>{openId === a.id ? '닫기' : a.sizes.length ? `평형·가격 (${a.sizes.length})` : '평형·가격 등록'}</button>
              <button className={'btn sm ' + (a.active ? 'ghost' : '')} onClick={() => toggle(a)}>{a.active ? '중지' : '다시 받기'}</button>
              {!a.active && <button className="btn sm danger" onClick={() => remove(a)} aria-label="삭제">삭제</button>}
              </div>
            </div>
          )).flatMap((el, i) => pg.items[i].id === openId ? [el, <SizesEditor key={'s' + pg.items[i].id} a={pg.items[i]} onSaved={async () => { await load(); }} />]
            : pg.items[i].id === infoId ? [el, <AptInfoEditor key={'i' + pg.items[i].id} a={pg.items[i]} teams={tms.teams} onSaved={async () => { setInfoId(null); await load(); }} />]
            : pg.items[i].id === qrId ? [el, <AptQr key={'q' + pg.items[i].id} a={pg.items[i]} />] : [el])}
        {list && <Pager t={pg} />}
      </div>

      <ClosedDaysCard apts={(list ?? []).filter(a => a.active).map(a => a.name)} />


    </section>
  );
}

/* ---- 접수 중지일 (v15, 22차): 특정 날짜 하루를 신청 불가로 잠금. 신청 페이지 날짜 칩 회색 + 선택 불가, 신청 목록 격자에는 행이 남고 "중지" 표시
 *  40차(v20): 단지별 — "전체 단지" 또는 단지 하나를 골라 그 단지만 막음(같은 날 여러 단지를 따로 추가 가능)
 *  41차(v21): 휴가로 출동 가능 기사(전체 기사·관리자)가 2명 미만이 되는 날은 자동으로 전체 단지 접수 불가 — 이 카드에 읽기 전용으로 표시(풀려면 휴가를 고침) ---- */
function ClosedDaysCard({ apts }: { apts: string[] }) {
  const { toast, confirm } = useUi();
  const { requests } = useRequests();
  const [list, setList] = useState<ClosedDay[] | null>(null);
  const [day, setDay] = useState('');
  const [apt, setApt] = useState('');   // '' = 전체 단지
  const [slot, setSlot] = useState('');   // 43차: '' = 하루 전체, 시간대 = 그 시간대만
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.listClosedDays().then(setList).catch(e => toast('접수 중지일 불러오기 실패: ' + e.message));
  useEffect(() => { load(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, []);
  const t0 = today();
  const upcoming = (list ?? []).filter(c => c.day >= t0);
  // 41차: 휴가로 자동 접수 불가가 되는 날(앞으로 60일의 평일)
  const techs = useTechs();
  const vac = useVacations();
  const end60 = (() => { const t = new Date(); t.setDate(t.getDate() + 60); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; })();
  const vacDays = blockedDays(techs.map(x => x.id), vac.list, t0, end60, vac.offs);   // 47차: 하루 전체 요일 휴무 포함
  /** 그 날(그 단지에) 이미 잡힌 미완료 신청 */
  const countOn = (d: string, a = '', t = '') => requests.filter(r => r.status !== '완료' && (t ? r.wish === d + ' ' + t : r.wish.startsWith(d)) && (!a || r.addr === a || r.addr.startsWith(a + ' '))).length;
  const what = (d: string, a = '', t = '') => `${fmtWish(d)}${t ? ' ' + shortSlot(t) : ''} ${scopeLabel(a)}`;

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return toast('중지할 날짜를 선택하세요');
    if (day < t0) return toast('오늘 이후 날짜만 중지할 수 있습니다');
    if ((list ?? []).some(c => c.day === day && !c.apt && !c.slot)) return toast(`${fmtWish(day)} 은 이미 전체 단지 접수 중지입니다`);
    if (apt && (list ?? []).some(c => c.day === day && !c.apt && (c.slot ?? '') === slot)) return toast(`${what(day, '', slot)} 은 이미 전체 단지 접수 중지입니다`);
    const n = countOn(day, apt, slot);
    if (n && !await confirm(`${what(day, apt, slot)} 에는 이미 신청 ${n}건이 잡혀 있습니다. 그 신청은 그대로 두고 새 접수만 막을까요?`, '중지')) return;
    setBusy(true);
    try {
      await api.addClosedDay(day, reason.trim(), apt, slot);
      if (!apt) for (const c of (list ?? []).filter(c => c.day === day && c.apt && (c.slot ?? '') === slot)) await api.removeClosedDay(day, c.apt, slot);   // 전체 단지로 막으면 같은 범위의 단지별 줄은 필요 없음
      if (!slot) for (const c of (list ?? []).filter(c => c.day === day && c.slot && (!apt ? true : c.apt === apt))) await api.removeClosedDay(day, c.apt ?? '', c.slot);   // 하루 전체로 막으면 그 범위의 시간대 줄도 필요 없음
      setDay(''); setReason(''); toast(`${what(day, apt, slot)} 접수를 중지했습니다${apt ? ' — 다른 단지는 그대로 받습니다' : ''}`); await load();
    }
    catch (ex) { toast('실패: ' + (ex as Error).message); }
    finally { setBusy(false); }
  }
  async function remove(c: ClosedDay) {
    if (!await confirm(`${what(c.day, c.apt, c.slot)} 접수를 다시 받을까요?`, '다시 받기')) return;
    try { await api.removeClosedDay(c.day, c.apt ?? '', c.slot ?? ''); toast(`${what(c.day, c.apt, c.slot)} 접수를 다시 받습니다`); await load(); }
    catch (ex) { toast('실패: ' + (ex as Error).message); }
  }
  return (
    <div className="card closedcard">
      <h3 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--deep)' }}>접수 중지일</h3>
      <p className="note" style={{ margin: '0 0 12px' }}>고른 날짜 하루(또는 <b>시간대 하나만</b>)는 신청 페이지 접수가 막힙니다(주말·공휴일과 같은 처리). <b>전체 단지</b>를 막거나 <b>단지 하나만</b> 골라 막을 수 있습니다 — 예: 인덕원은 막고 다른 단지는 그대로 접수. 이미 잡힌 신청은 그대로 남고, 신청 목록 격자의 날짜 박스(하루 전체)·빈 시간대 칸(그 시간대)을 눌러도 같은 설정을 할 수 있습니다. 관리자 수동 추가는 그대로 저장됩니다. 신청 페이지는 <b>오늘·내일 접수도 받지 않습니다</b>(2일 후 날짜부터 선택, 45차).</p>
      <div className={'note vacclosed' + (vacDays.length ? ' on' : '')}>{vacDays.length
        ? <>휴가·요일 휴무로 자동 접수 불가(출동 가능 기사 2명 미만) — <b>{fmtDays(vacDays)}</b> · 전체 단지. 풀려면 기사 관리에서 휴가·요일 휴무를 고치세요.</>
        : '휴가·요일 휴무로 출동 가능 기사(기사 + 관리자)가 2명 미만이 되는 날은 자동으로 전체 단지 접수가 막힙니다(시간대 휴무는 그 시간대만 마감) — 앞으로 60일 안에는 해당하는 날이 없습니다.'}</div>
      <form className="row closedform" onSubmit={add} noValidate>
        <input type="date" value={day} min={t0} onChange={e => setDay(e.target.value)} aria-label="중지할 날짜" />
        <select value={apt} onChange={e => setApt(e.target.value)} aria-label="중지할 단지">
          <option value="">전체 단지</option>
          {apts.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <select value={slot} onChange={e => setSlot(e.target.value)} aria-label="중지할 시간대">
          <option value="">하루 전체</option>
          {TIMES.map(t => <option key={t} value={t}>{t}만</option>)}
        </select>
        <input value={reason} onChange={e => setReason(e.target.value)} placeholder="사유 (선택) 예: 장비 점검" aria-label="중지 사유" maxLength={40} />
        <button className="btn sm" type="submit" disabled={busy}>{busy ? '저장 중…' : '접수 중지'}</button>
      </form>
      {!list ? <div className="loading">불러오는 중…</div>
        : !upcoming.length ? <p className="note" style={{ marginTop: 10 }}>중지한 날짜가 없습니다. 주말·공휴일은 따로 지정하지 않아도 항상 접수하지 않습니다.</p>
        : <div className="closedlist">
            {upcoming.map(c => {
              const n = countOn(c.day, c.apt, c.slot);
              return (
                <div key={c.day + '|' + (c.apt ?? '') + '|' + (c.slot ?? '')} className="tech closed" data-day={c.day} data-apt={c.apt ?? ''} data-slot={c.slot ?? ''}>
                  <div className="tinfo">
                    <div className="tname">{fmtWish(c.day)}{c.slot && <span className="ctag slot">{shortSlot(c.slot)}만</span>}<span className={'ctag' + (c.apt ? ' apt' : '')}>{scopeLabel(c.apt)}</span></div>
                    <div className="note" style={{ marginTop: 2 }}>{c.reason || '사유 없음'}{n > 0 && ` · 이미 잡힌 신청 ${n}건`}</div>
                  </div>
                  <button className="btn sm ghost" onClick={() => remove(c)}>다시 받기</button>
                </div>
              );
            })}
          </div>}
    </div>
  );
}

/** 단지 정보 한 줄 요약(목록 행) — 입력된 것만 */
function aptMeta(a: Apartment) {
  const parts = [a.address, a.households ? `${a.households.toLocaleString('ko-KR')}세대` : '', a.built_year ? `${a.built_year}년 준공` : '', a.heating, a.ad_cost ? `광고비 ${a.ad_cost.toLocaleString('ko-KR')}원` : ''].filter(Boolean);
  return parts.length ? parts.join(' · ') : '단지 정보 미입력 (주소·세대 수·준공연도·난방·광고비)';
}

/** 단지 정보 입력 칸(추가·수정 공용): 주소 · 세대 수 · 준공연도 · 난방방식 · 누적 광고비 */
function AptInfoFields({ v, onChange }: { v: ApartmentInfo; onChange: (v: ApartmentInfo) => void }) {
  const num = (s: string) => { const d = s.replace(/\D/g, ''); return d ? Number(d) : null; };
  return (
    <div className="aptinfo">
      <label className="field"><span>주소</span><input value={v.address} onChange={e => onChange({ ...v, address: e.target.value })} placeholder="예: 경기 안양시 동안구 관양동" aria-label="주소" /></label>
      <div className="grid2">
        <label className="field"><span>세대 수</span><input inputMode="numeric" value={v.households ?? ''} onChange={e => onChange({ ...v, households: num(e.target.value) })} placeholder="예: 1300" aria-label="세대 수" /></label>
        <label className="field"><span>준공연도</span><input inputMode="numeric" value={v.built_year ?? ''} onChange={e => onChange({ ...v, built_year: num(e.target.value.slice(0, 4)) })} placeholder="예: 2004" aria-label="준공연도" /></label>
        <label className="field"><span>난방방식</span>
          <select value={v.heating} onChange={e => onChange({ ...v, heating: e.target.value })} aria-label="난방방식">
            <option value="">선택</option>{HEATINGS.map(h => <option key={h} value={h}>{h}</option>)}
          </select></label>
        <label className="field"><span>광고비 누적 (원)</span><input inputMode="numeric" value={v.ad_cost ? v.ad_cost.toLocaleString('ko-KR') : ''} onChange={e => onChange({ ...v, ad_cost: num(e.target.value) ?? 0 })} placeholder="0" aria-label="광고비" /></label>
      </div>
    </div>
  );
}

/** 단지 행의 팀 한 줄(45차 우선순위 + 50차 배정 제외) */
function teamsLine(a: Apartment, teams: TeamRow[]) {
  const on = teamOrderFor(teams, a.team_priority).filter(t => !teamExcludedFor(a, t.id)), off = teams.filter(t => teamExcludedFor(a, t.id));
  if (!on.length) return `모든 팀 배정 제외 (${off.map(t => t.name).join(', ')}) — 신청 페이지 마감, 수동 지정만`;
  return `팀 우선순위 ${on.map(t => t.name).join(' → ')}${!(a.team_priority ?? []).length && !off.length ? ' (기본 순서 — 단지 정보에서 바꿀 수 있음)' : ''}${off.length ? ` · 배정 제외 ${off.map(t => t.name).join(', ')}` : ''}`;
}

/** 기존 단지의 정보 수정 (+ 45차: 팀 우선순위 — 자동 배정이 이 순서로 팀을 고름 · 50차: 배정 제외 팀) */
function AptInfoEditor({ a, teams, onSaved }: { a: Apartment; teams: TeamRow[]; onSaved: () => Promise<void> }) {
  const { toast } = useUi();
  const [v, setV] = useState<ApartmentInfo>({ address: a.address ?? '', households: a.households ?? null, built_year: a.built_year ?? null, heating: a.heating ?? '', ad_cost: a.ad_cost ?? 0 });
  const [order, setOrder] = useState<string[]>(() => teamOrderFor(teams, a.team_priority).map(t => t.id));
  const [excl, setExcl] = useState<string[]>(() => (a.team_exclude ?? []).filter(id => teams.some(t => t.id === id)));   // 50차(v27): 이 단지에 자동 배정하지 않을 팀
  const [busy, setBusy] = useState(false);
  const toggleExcl = (id: string) => setExcl(e => e.includes(id) ? e.filter(x => x !== id) : [...e, id]);
  const allExcluded = teams.length > 0 && excl.length >= teams.length;
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= order.length) return; const c = [...order]; [c[i], c[j]] = [c[j], c[i]]; setOrder(c); };
  async function save() {
    if (v.built_year && (v.built_year < 1950 || v.built_year > 2100)) return toast('준공연도를 확인하세요 (예: 2004)');
    setBusy(true);
    if (allExcluded && !confirm(`${a.name} 은(는) 모든 팀을 배정 제외했습니다.\n이 단지는 신청 페이지에서 "마감" 으로 보여 새 신청을 받지 못합니다(관리자 수동 추가·기사 지정은 가능).\n그대로 저장할까요?`)) return;
    try { await api.setApartment(a.id, { ...v, ...(teams.length ? { team_priority: order, team_exclude: excl } : {}) }); toast(`${a.name} 단지 정보 저장`); await onSaved(); }
    catch (ex) { toast('저장 실패: ' + (ex as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <div className="sizes-editor">
      <div className="note" style={{ marginTop: 0, marginBottom: 8 }}>{a.name} — 현황 탭의 단지 카드에 표시됩니다. 광고비는 이 단지에 쓴 누적 금액을 적습니다.</div>
      <AptInfoFields v={v} onChange={setV} />
      {teams.length > 0 && <div className="teamprio" aria-label="팀 우선순위">
        <div className="note" style={{ margin: '8px 0 4px' }}><b>팀 우선순위 · 배정 제외</b> — 이 단지 신청이 들어오면 위에서부터 차례로 배정합니다(팀원 휴가 · 같은 날 다른 단지 일정 · 같은 시간대 일정이 있는 팀은 건너뜀). 예: 송파삼성래미안은 1팀 → 2팀, 인덕원은 2팀 → 1팀. <b>"배정 제외"</b> 를 켠 팀은 이 단지에 자동 배정하지 않습니다(관리자가 직접 지정하는 것은 가능).</div>
        {order.map((id, i) => { const t = teams.find(x => x.id === id); const off = excl.includes(id); return t ? (
          <div key={id} className={'priorow' + (off ? ' off' : '')}><span className="pn">{off ? '–' : i + 1}</span><span className="pt">{t.name}</span>
            <label className="pex"><input type="checkbox" checked={off} onChange={() => toggleExcl(id)} aria-label={`${t.name} 배정 제외`} /> 배정 제외</label>
            <button type="button" className="btn sm ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`${t.name} 우선순위 위로`}>↑</button>
            <button type="button" className="btn sm ghost" onClick={() => move(i, 1)} disabled={i === order.length - 1} aria-label={`${t.name} 우선순위 아래로`}>↓</button></div>) : null; })}
        {allExcluded && <div className="warn exclall">모든 팀을 배정 제외하면 이 단지는 신청 페이지에서 "마감" 으로 보입니다(새 신청을 받지 않음). 관리자 수동 추가·기사 지정은 그대로 됩니다.</div>}
      </div>}
      <div className="acts" style={{ marginTop: 8 }}><button type="button" className="btn sm" onClick={save} disabled={busy}>{busy ? '저장 중…' : '단지 정보 저장'}</button></div>
    </div>
  );
}

type SizeRow = { size: string; price: string; heat: string };   // price = 수도+난방 통합, heat = 난방배관만(선택, 비우면 통합 하나만)
/** 편집 줄 → 저장용 목록. 문제가 있으면 안내 문구(string) 반환. 편집 칸에는 숫자만(평형 "25", 가격 "300000"), 저장은 "25평형" + 숫자 */
function rowsToSizes(rows: SizeRow[]): SizeOption[] | string {
  const out: SizeOption[] = [];
  for (const r of rows) {
    const size = r.size ? r.size + '평형' : ''; const price = Number(r.price); const heat = Number(r.heat);
    if (!r.size && !r.price && !r.heat) continue;   // 빈 줄은 무시
    if (!size) return '평형을 입력하세요 (숫자만, 예: 25)';
    if (!(price > 0)) return `"${size}" 의 수도+난방 가격을 숫자로 입력하세요`;
    if (r.heat && !(heat > 0)) return `"${size}" 의 난방배관만 가격을 숫자로 입력하세요 (없으면 비워 두세요)`;
    if (heat > 0 && heat >= price) return `"${size}" 의 난방배관만 가격은 수도+난방 가격보다 낮아야 합니다`;
    if (out.some(o => o.size === size)) return `"${size}" 이 두 번 있습니다`;
    out.push(heat > 0 ? { size, price, price_heat: heat } : { size, price });
  }
  return out;
}

/** 평형·가격 편집 줄 목록(추가·삭제·순서) — 단지 추가 폼과 기존 단지 편집기가 같이 씀 */
function SizeRows({ rows, setRows }: { rows: SizeRow[]; setRows: (r: SizeRow[]) => void }) {
  const { confirm } = useUi();
  const set = (i: number, k: 'size' | 'price' | 'heat', v: string) => { const d = v.replace(/\D/g, ''); setRows(rows.map((r, j) => j === i ? { ...r, [k]: d } : r)); };
  const add = () => setRows([...rows, { size: '', price: '', heat: '' }]);
  const fmtNum = (v: string) => v ? Number(v).toLocaleString('ko-KR') : '';
  const del = async (i: number) => { if (rows[i].size || rows[i].price || rows[i].heat) { if (!await confirm(`"${rows[i].size || '이 줄'}" 을 지울까요?`, '삭제')) return; } setRows(rows.filter((_, j) => j !== i)); };
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= rows.length) return; const c = [...rows]; [c[i], c[j]] = [c[j], c[i]]; setRows(c); };
  return (
    <>
      <div className="size-row size-head"><span>평형</span><span>수도+난방 (원)</span><span>난방만 (원, 선택)</span><span /><span /><span /></div>
      {rows.map((r, i) => (
        <div key={i} className="size-row">
          <input inputMode="numeric" value={r.size} onChange={e => set(i, 'size', e.target.value)} placeholder="25" aria-label="평형" />
          <input inputMode="numeric" value={fmtNum(r.price)} onChange={e => set(i, 'price', e.target.value)} placeholder="300,000" aria-label="가격" />
          <input inputMode="numeric" value={fmtNum(r.heat)} onChange={e => set(i, 'heat', e.target.value)} placeholder="비우면 통합만" aria-label="난방만 가격" />
          <button type="button" className="btn sm ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label="위로">↑</button>
          <button type="button" className="btn sm ghost" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label="아래로">↓</button>
          <button type="button" className="btn sm danger" onClick={() => del(i)} aria-label="삭제">✕</button>
        </div>
      ))}
      <div className="row" style={{ marginTop: 8 }}><button type="button" className="btn sm ghost" onClick={add}>＋ 평형 추가</button></div>
    </>
  );
}

/** 단지 하나의 평형·가격 목록 편집 — 저장하면 신청 페이지의 선택지가 바로 바뀜 */
function SizesEditor({ a, onSaved }: { a: Apartment; onSaved: () => Promise<void> }) {
  const { toast } = useUi();
  const [rows, setRows] = useState<SizeRow[]>(a.sizes.map(o => ({ size: o.size.replace(/\D/g, ''), price: String(o.price), heat: o.price_heat ? String(o.price_heat) : '' })));
  const [busy, setBusy] = useState(false);

  async function save() {
    const out = rowsToSizes(rows); if (typeof out === 'string') return toast(out);
    setBusy(true);
    try { await api.setApartment(a.id, { sizes: out }); toast(out.length ? `${a.name} 평형·가격 ${out.length}개 저장` : `${a.name} 목록 비움 — 등록 전까지 이 단지는 접수할 수 없습니다`); await onSaved(); }
    catch (ex) { toast('저장 실패: ' + (ex as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <div className="sizes-editor">
      <div className="note" style={{ marginTop: 0, marginBottom: 8 }}>{a.name} — 평형·가격 모두 숫자만 입력합니다. "난방만" 을 비우면 신청 페이지에 "{rows[0]?.size ? sizeLabels({ size: rows[0].size + '평형', price: Number(rows[0].price) || 0 }).join(' / ') : '25평형(300,000원)'}" 하나만, 적으면 "25평형 난방배관만(200,000원)" · "25평형 수도+난방배관(300,000원)" 두 가지로 표시됩니다. 목록이 비어 있으면 이 단지는 접수할 수 없습니다.</div>
      <SizeRows rows={rows} setRows={setRows} />
      <div className="acts" style={{ marginTop: 8 }}>
        <button type="button" className="btn sm" onClick={save} disabled={busy}>{busy ? '저장 중…' : '평형·가격 저장'}</button>
      </div>
    </div>
  );
}

/** 45차: 단지 신청 페이지 QR·링크 — 주소 = 이 앱 주소 + #/apply?apt=단지명(URL 인코딩). QR 은 앱 안에서 생성(lib/qr), PNG·SVG 로 저장 · 링크 복사 */
function AptQr({ a }: { a: Apartment }) {
  const { toast } = useUi();
  const url = `${window.location.origin}${window.location.pathname}#/apply?apt=${encodeURIComponent(a.name)}`;
  const svg = qrSvg(url, 192);
  const file = `QR_${a.name}_신청페이지`;
  const download = (href: string, name: string) => { const el = document.createElement('a'); el.href = href; el.download = name; document.body.appendChild(el); el.click(); el.remove(); };
  async function copy() {
    try { await navigator.clipboard.writeText(url); toast('신청 페이지 링크를 복사했습니다'); }
    catch { window.prompt('아래 링크를 길게 눌러 복사하세요', url); }
  }
  function savePng() { const d = qrPngDataUrl(url, 12); if (!d) return toast('QR 을 만들 수 없습니다'); download(d, file + '.png'); toast('QR(PNG)을 저장합니다'); }
  function saveSvg() { if (!svg) return toast('QR 을 만들 수 없습니다'); const b = new Blob([svg], { type: 'image/svg+xml' }); const u = URL.createObjectURL(b); download(u, file + '.svg'); setTimeout(() => URL.revokeObjectURL(u), 2000); toast('QR(SVG)을 저장합니다'); }
  return (
    <div className="sizes-editor aptqr" data-apt={a.name}>
      <div className="note" style={{ marginTop: 0, marginBottom: 8 }}>{a.name} 신청 페이지 — 이 QR 을 찍거나 링크를 열면 단지가 고정된 신청 1단계로 바로 들어갑니다. 단지 이름을 바꾸면 QR 도 다시 만들어야 합니다{!a.active && ' · 지금은 접수 중지 상태라 신청 페이지에서 단지를 다시 고르게 됩니다'}.</div>
      <div className="qrwrap">
        {svg ? <div className="qrimg" dangerouslySetInnerHTML={{ __html: svg }} aria-label={`${a.name} 신청 페이지 QR`} /> : <div className="warn">QR 을 만들 수 없습니다</div>}
        <div className="qrside">
          <input className="qrurl" readOnly value={url} aria-label="신청 페이지 링크" onFocus={e => e.currentTarget.select()} />
          <div className="acts qrbtns">
            <button type="button" className="btn sm" onClick={copy}>링크 복사</button>
            <button type="button" className="btn sm ghost" onClick={savePng}>QR 저장 (PNG)</button>
            <button type="button" className="btn sm ghost" onClick={saveSvg}>QR 저장 (SVG)</button>
          </div>
          <div className="note" style={{ margin: 0 }}>인쇄물에는 PNG(큰 그림) 또는 SVG(벡터)를 쓰세요. 주소가 바뀌면(도메인 연결 등) 다시 저장해야 합니다.</div>
        </div>
      </div>
    </div>
  );
}
