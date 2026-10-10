/** 관리자 · 현황 대시보드(#/stats) — 사용자 참고 시안(깨집앱/analytics.html, BI 대시보드) 구성을 앱 테마로 옮김
 *  기간(34차: 달력 단위 — 주간 = 이번 주 월~일 · 월간 = 이번 달 · 분기 = 이번 분기 · 연간 = 올해, ‹ › 로 앞 기간 · 전체) — 예약은 신청일, 시공·매출은 **실제 시공일**(리포트 work_date, 29차; 없으면 완료일) 기준
 *  → 맨 위 기사별 완료 실적 표(정·부·매출, 28차) → 지표 카드(총 매출·총 예약·총 시공·완료율·평균 객단가·총 광고비, 이전 기간 대비 증감)
 *  → 그래프(매출 추이 · 예약 추이 · 단지별 매출 · 평형별 예약 · 기사별 실적 · 요일별 예약) → 최근 예약 표 → 단지별 현황 카드(32차: 총 접수·예약 중·시공 완료 / 단지 정보 + 매출·예약·시공·광고비)
 *  매출 = 시공 완료 건의 평형 가격("25평형(300,000원)") 합계 · 예약 = 삭제되지 않은 모든 신청 · 시공 = 완료 건 · 광고비 = 설정 탭 단지별 누적(기간 무관) */
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import ChartBox, { GRID, SERIES } from '../components/ChartBox';
import { useRequests } from '../lib/data';
import { dow, fmtTs, fmtWish, mapQuery } from '../lib/format';
import { priceOfRequest, type Apartment, type Request } from '../lib/types';
import { useUi } from '../lib/ui';

type Period = 'week' | 'month' | 'quarter' | 'year' | 'all';
const PERIODS: [Period, string][] = [['week', '주간'], ['month', '월간'], ['quarter', '분기'], ['year', '연간'], ['all', '전체']];   // 34차: 달력 단위(이번 주 월~일 · 이번 달 · 이번 분기 · 올해) — ranges()
const DOWS = ['월', '화', '수', '목', '금', '토', '일'];

/** 신청 항목에서 가격(원) — "평형·가격: 25평형(300,000원)" → 300000, 없으면 0 */
export const priceOf = (r: Request) => priceOfRequest(r);   // 29차: 기사가 적은 실제 금액 우선
/** 주소에서 단지명(동·호수 제거) */
export const aptOf = (r: Request) => mapQuery(r.addr).trim() || '(단지 미상)';
/** 평형대: "25평형" → "20평대" */
export const sizeBandOf = (r: Request) => { const m = /(\d+)\s*평형/.exec(r.extras); return m ? `${Math.floor(Number(m[1]) / 10) * 10}평대` : '미지정'; };
export const won = (n: number) => n.toLocaleString('ko-KR') + '원';
const isDone = (r: Request) => r.status === '완료';
const revenue = (list: Request[]) => list.filter(isDone).reduce((s, r) => s + priceOf(r), 0);
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** 기간 시작/끝 — 34차: 모두 달력 단위. 주간 = 월~일, 월간 = 그 달 1일~말일(10월), 분기 = 1~3·4~6·7~9·10~12월(4분기), 연간 = 1/1~12/31(2026년).
 *  off = 0 이면 오늘이 속한 기간, -1 이면 바로 앞 기간 … (‹ › 로 넘김). 이전 기간(증감 비교) = 바로 앞 주·달·분기·해. end·prevEnd 는 다음 기간 첫날 0시(미포함) */
function ranges(p: Period, off = 0) {
  if (p === 'all') return null;
  const t = startOfDay(new Date());
  const md = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;
  if (p === 'week') {
    const mon = addDays(t, -((t.getDay() + 6) % 7) + off * 7);
    return { start: mon, end: addDays(mon, 7), prevStart: addDays(mon, -7), prevEnd: mon, label: `${md(mon)}(월)~${md(addDays(mon, 6))}(일)`, now: '이번 주' };
  }
  if (p === 'month') {
    const s = new Date(t.getFullYear(), t.getMonth() + off, 1);
    return { start: s, end: new Date(s.getFullYear(), s.getMonth() + 1, 1), prevStart: new Date(s.getFullYear(), s.getMonth() - 1, 1), prevEnd: s, label: `${s.getFullYear()}년 ${s.getMonth() + 1}월`, now: '이번 달' };
  }
  if (p === 'quarter') {
    const s = new Date(t.getFullYear(), Math.floor(t.getMonth() / 3) * 3 + off * 3, 1);
    return { start: s, end: new Date(s.getFullYear(), s.getMonth() + 3, 1), prevStart: new Date(s.getFullYear(), s.getMonth() - 3, 1), prevEnd: s, label: `${s.getFullYear()}년 ${Math.floor(s.getMonth() / 3) + 1}분기`, now: '이번 분기' };
  }
  const s = new Date(t.getFullYear() + off, 0, 1);
  return { start: s, end: new Date(s.getFullYear() + 1, 0, 1), prevStart: new Date(s.getFullYear() - 1, 0, 1), prevEnd: s, label: `${s.getFullYear()}년`, now: '올해' };
}
const within = (r: Request, a: Date, b: Date) => { const t = new Date(r.submitted_at).getTime(); return t >= a.getTime() && t < b.getTime(); };
/** 시공 시각(29차) — 리포트의 실제 시공일(work_date) 우선, 없으면 완료 처리 시각 → 마지막 갱신. 완료 처리를 나중에 해도 실제 시공한 날의 실적으로 집계 */
const doneAt = (r: Request) => new Date(r.record?.work_date ? r.record.work_date + 'T12:00:00' : (r.completed_at ?? r.updated_at)).getTime();
const doneWithin = (r: Request, a: Date, b: Date) => isDone(r) && doneAt(r) >= a.getTime() && doneAt(r) < b.getTime();

/** 추이 그래프의 구간: 주간·월간 = 일별, 분기 = 주별(분기 첫날부터 7일씩, 마지막 구간은 분기 끝까지), 연간 = 그 해 1~12월, 전체 = 첫 신청 달부터 이번 달까지 월별 */
function buckets(list: Request[], p: Period, off = 0) {   // list = 예약(신청일 기준) ∪ 완료(완료일 기준) 를 합친 목록
  const rg = ranges(p, off);
  const out: { label: string; from: Date; to: Date }[] = [];
  if (p === 'week' || p === 'month') {
    for (let d = rg!.start; d < rg!.end; d = addDays(d, 1)) out.push({ label: `${d.getMonth() + 1}/${d.getDate()}`, from: d, to: addDays(d, 1) });
  } else if (p === 'quarter') {
    for (let d = rg!.start; d < rg!.end; d = addDays(d, 7)) { const to = addDays(d, 7) < rg!.end ? addDays(d, 7) : rg!.end; out.push({ label: `${d.getMonth() + 1}/${d.getDate()}~`, from: d, to }); }
  } else if (p === 'year') {
    for (let m = 0; m < 12; m++) out.push({ label: `${m + 1}월`, from: new Date(rg!.start.getFullYear(), m, 1), to: new Date(rg!.start.getFullYear(), m + 1, 1) });
  } else {
    const first = list.length ? new Date(Math.min(...list.map(r => new Date(r.submitted_at).getTime()))) : new Date();
    let d = new Date(first.getFullYear(), first.getMonth(), 1); const end = new Date();
    while (d <= end) { const n = new Date(d.getFullYear(), d.getMonth() + 1, 1); out.push({ label: `${String(d.getFullYear()).slice(2)}.${d.getMonth() + 1}`, from: d, to: n }); d = n; }
  }
  return out.map(b => ({ label: b.label, booked: list.filter(r => within(r, b.from, b.to)).length, sales: revenue(list.filter(r => doneWithin(r, b.from, b.to))) }));   // 매출은 완료일 구간
}

function groupCount(list: Request[], keyOf: (r: Request) => string, order?: string[]) {
  const m = new Map<string, number>();
  for (const r of list) { const k = keyOf(r); m.set(k, (m.get(k) ?? 0) + 1); }
  const keys = order ? order.filter(k => m.has(k)) : [...m.keys()].sort((a, b) => (m.get(b)! - m.get(a)!) || a.localeCompare(b, 'ko'));
  return { labels: keys, values: keys.map(k => m.get(k)!) };
}

/** 증감 표시: 이전 기간 대비 % (전체 기간이면 '누적') */
function Change({ cur, prev, pct, all }: { cur: number; prev: number; pct?: boolean; all: boolean }) {
  if (all) return <span className="kchg flat">누적 전체</span>;
  if (!prev && !cur) return <span className="kchg flat">— 이전 기간 대비</span>;
  const diff = pct ? cur - prev : prev ? (cur - prev) / prev * 100 : 100;
  const cls = Math.abs(diff) < 0.5 ? 'flat' : diff > 0 ? 'up' : 'down';
  const txt = Math.abs(diff) < 0.5 ? '변동 없음' : `${diff > 0 ? '▲' : '▼'} ${Math.abs(Math.round(diff))}${pct ? '%p' : '%'}`;
  return <span className={'kchg ' + cls}>{txt} <em>이전 기간 대비</em></span>;
}

export default function Stats() {
  const { requests, loading, error, reload } = useRequests();
  const { toast } = useUi();
  const [period, setPeriodRaw] = useState<Period>('week');   // 28차: 기본 주간
  const [off, setOff] = useState(0);   // 34차: 0 = 오늘이 속한 주·달·분기·해, -1 = 그 앞 … (탭을 바꾸면 0 으로)
  const setPeriod = (p: Period) => { setPeriodRaw(p); setOff(0); };
  const [apts, setApts] = useState<Apartment[] | null>(null);
  useEffect(() => { api.adminListApartments().then(setApts).catch(e => toast('단지 목록 불러오기 실패: ' + e.message)); }, [requests.length]);   // eslint-disable-line react-hooks/exhaustive-deps

  const all = useMemo(() => requests.filter(r => !r.deleted_at), [requests]);
  const rg = ranges(period, off);
  // 예약(booked) = 신청일이 기간 안 · 완료(doneL) = 완료일이 기간 안 (28차 — 지난주 신청해 이번 주 완료한 건도 이번 주 실적)
  const booked = useMemo(() => rg ? all.filter(r => within(r, rg.start, rg.end)) : all, [all, period, off]);   // eslint-disable-line react-hooks/exhaustive-deps
  const doneL = useMemo(() => rg ? all.filter(r => doneWithin(r, rg.start, rg.end)) : all.filter(isDone), [all, period, off]);   // eslint-disable-line react-hooks/exhaustive-deps
  const prevB = useMemo(() => rg ? all.filter(r => within(r, rg.prevStart, rg.prevEnd)) : [], [all, period, off]);   // eslint-disable-line react-hooks/exhaustive-deps
  const prevD = useMemo(() => rg ? all.filter(r => doneWithin(r, rg.prevStart, rg.prevEnd)) : [], [all, period, off]);   // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => { const ids = new Set(booked.map(r => r.id)); return [...booked, ...doneL.filter(r => !ids.has(r.id))]; }, [booked, doneL]);   // 그래프·카드용 합집합
  const isAll = period === 'all';
  // 34차: 기간 선택 목록(월간·분기·연간) — 가장 오래된 기록이 있는 기간부터 이번 기간까지 "2026년 10월 / 2026년 4분기 / 2026년". 주간은 ‹ › 만
  const periodOpts = useMemo(() => {
    if (period === 'week' || period === 'all') return [];
    const first = all.reduce((m, r) => Math.min(m, new Date(r.submitted_at).getTime(), isDone(r) ? doneAt(r) : Infinity), Date.now());
    const out: { off: number; label: string }[] = [];
    for (let o = 0; o > -240; o--) { const x = ranges(period, o)!; out.push({ off: o, label: x.label }); if (x.start.getTime() <= first) break; }
    if (off < out[out.length - 1].off) for (let o = out[out.length - 1].off - 1; o >= off; o--) out.push({ off: o, label: ranges(period, o)!.label });   // ‹ 로 더 앞까지 넘긴 경우
    return out;
  }, [all, period, off]);

  // 지표
  const k = { sales: revenue(doneL), booked: booked.length, done: doneL.length };
  const pk = { sales: revenue(prevD), booked: prevB.length, done: prevD.length };
  const rate = (x: typeof k) => x.booked ? Math.round(x.done / x.booked * 100) : 0;
  const avg = (x: typeof k) => x.done ? Math.round(x.sales / x.done) : 0;
  const adTotal = (apts ?? []).reduce((s, a) => s + (a.ad_cost || 0), 0);

  // 그래프 데이터
  const tr = useMemo(() => buckets(list, period, off), [list, period, off]);
  const byApt = useMemo(() => { const m = new Map<string, number>(); for (const r of doneL) { const a = aptOf(r); m.set(a, (m.get(a) ?? 0) + priceOf(r)); } const keys = [...m.keys()].sort((a, b) => m.get(b)! - m.get(a)!); return { labels: keys, values: keys.map(x => m.get(x)!) }; }, [list]);
  const bySize = useMemo(() => groupCount(list, sizeBandOf, [...new Set(list.map(sizeBandOf))].sort((a, b) => (parseInt(a) || 999) - (parseInt(b) || 999))), [list]);
  // 기사별 완료 실적(28차): 정 = assignee_name(없으면 리포트 작성 기사), 부 = assignee2_name. 매출은 정 기준(중복 합산 방지)
  const byTech = useMemo(() => {
    const m = new Map<string, { lead: number; sub: number; sales: number }>();
    const get = (n: string) => m.get(n) ?? m.set(n, { lead: 0, sub: 0, sales: 0 }).get(n)!;
    for (const r of doneL) {
      const lead = r.assignee_name || r.record?.worker_name || '(미지정)'; const c = get(lead); c.lead++; c.sales += priceOf(r);
      if (r.assignee2_name && r.assignee2_name !== lead) get(r.assignee2_name).sub++;
    }
    const rows = [...m.entries()].map(([name, v]) => ({ name, total: v.lead + v.sub, ...v })).sort((a, b) => b.total - a.total || b.lead - a.lead || a.name.localeCompare(b.name, 'ko'));
    return { rows, labels: rows.map(x => x.name), lead: rows.map(x => x.lead), sub: rows.map(x => x.sub), sales: rows.map(x => x.sales) };
  }, [doneL]);
  const byDow = useMemo(() => groupCount(list, r => dow(r.wish.slice(0, 10)) || '미지정', DOWS), [list]);
  const recent = useMemo(() => [...all].sort((a, b) => b.submitted_at.localeCompare(a.submitted_at)).slice(0, 10), [all]);

  // 단지 카드(설정 탭 순서) + 미등록 단지
  const cards = useMemo(() => {
    const A = apts ?? [];
    // 32차: 예약 중 = 지금 완료되지 않은 건(신규·접수완료·출동중, 기간 무관) · 시공 완료 = 이 기간에 시공한 완료 건 · 총 접수 = 둘의 합
    const base = [...all.filter(r => !isDone(r)), ...doneL];
    const of = (name: string) => base.filter(r => r.addr === name || r.addr.startsWith(name + ' '));
    const known = A.map(a => ({ a, rs: of(a.name) }));
    const seen = new Set(known.flatMap(x => x.rs.map(r => r.id)));
    const rest = new Map<string, Request[]>();
    for (const r of base) if (!seen.has(r.id)) { const n = aptOf(r); rest.set(n, [...(rest.get(n) ?? []), r]); }
    const kpi = (rs: Request[]) => { const dn = rs.filter(isDone); return { sales: revenue(dn), total: rs.length, booked: rs.length - dn.length, done: dn.length }; };
    return [...known.map(x => ({ key: x.a.id, name: x.a.name, a: x.a as Apartment | null, k: kpi(x.rs) })),
      ...[...rest.entries()].sort((x, y) => x[0].localeCompare(y[0], 'ko')).map(([name, rs]) => ({ key: 'x' + name, name, a: null, k: kpi(rs) }))];
  }, [apts, all, doneL]);

  const pillCls = (s: Request['status']) => s === '신규' ? 'new' : s === '접수완료' ? 'acc' : s === '출동중' ? 'go' : 'done';
  const legendOff = { plugins: { legend: { display: false } } };
  const legendPos = (typeof window !== 'undefined' && window.innerWidth < 600 ? 'bottom' : 'right') as 'bottom' | 'right';   // 좁은 화면은 범례를 아래로
  const yCount = { beginAtZero: true, ticks: { precision: 0 }, grid: { color: GRID } };

  return (
    <section className="stats">
      <div className="stats-head">
        <div><h2>현황 대시보드</h2><p>예약은 신청일 · 시공·매출은 시공일 기준{rg ? ` · ${rg.start.getMonth() + 1}/${rg.start.getDate()}~${addDays(rg.end, -1).getMonth() + 1}/${addDays(rg.end, -1).getDate()}` : ''}</p></div>
        <div className="stats-tools">
          <div className="period" role="tablist">{PERIODS.map(([p, label]) => <button key={p} role="tab" aria-selected={period === p} className={period === p ? 'on' : ''} onClick={() => setPeriod(p)}>{label}</button>)}</div>
          {/* 34차: 달력 단위 기간 넘기기 — ‹ 2026년 10월 [이번 달] › (앞으로는 못 넘김: 이번 기간이 끝) */}
          {rg && (
            <div className="dnav pnav" role="navigation" aria-label="기간 넘기기">
              <button type="button" onClick={() => setOff(off - 1)} aria-label="이전 기간">‹</button>
              <span className="drange">{periodOpts.length
                ? <select className="psel" value={off} onChange={e => setOff(Number(e.target.value))} aria-label="기간 선택">{periodOpts.map(o => <option key={o.off} value={o.off}>{o.label}</option>)}</select>
                : <b>{rg.label}</b>}{off === 0 ? <span className="dtag">{rg.now}</span> : <button type="button" className="linkbtn" onClick={() => setOff(0)}>{rg.now}로</button>}</span>
              <button type="button" onClick={() => setOff(off + 1)} disabled={off >= 0} aria-label="다음 기간">›</button>
            </div>
          )}
          <button className="btn sm ghost" onClick={() => reload()} disabled={loading}>{loading ? '불러오는 중…' : '새로고침'}</button>
        </div>
      </div>
      {error && <p className="err">{error}</p>}

      <div className="chart table-card techtable">
        <h3>기사별 완료 실적 <small>{rg ? rg.label : '누적'} · 시공일 기준 · 정 = 대표 기사, 부 = 동행</small></h3>
        <div className="tablewrap">
          <table className="recent">
            <thead><tr><th>기사</th><th className="num">완료</th><th className="num">정</th><th className="num">부</th><th className="num">매출(정 기준)</th></tr></thead>
            <tbody>
              {!byTech.rows.length && <tr><td colSpan={5} className="empty small">이 기간에 완료된 시공이 없습니다</td></tr>}
              {byTech.rows.map(x => (
                <tr key={x.name}><td><b>{x.name}</b></td><td className="num"><b>{x.total}</b>건</td><td className="num">{x.lead}</td><td className="num">{x.sub}</td><td className="num">{x.sales ? won(x.sales) : '—'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="kpis">
        <div className="kpi k-sales"><small>총 매출</small><b>{won(k.sales)}</b><Change cur={k.sales} prev={pk.sales} all={isAll} /></div>
        <div className="kpi k-booked"><small>총 예약</small><b>{k.booked}<em>건</em></b><Change cur={k.booked} prev={pk.booked} all={isAll} /></div>
        <div className="kpi k-done"><small>총 시공</small><b>{k.done}<em>건</em></b><Change cur={k.done} prev={pk.done} all={isAll} /></div>
        <div className="kpi k-rate"><small>완료율</small><b>{rate(k)}<em>%</em></b><Change cur={rate(k)} prev={rate(pk)} pct all={isAll} /></div>
        <div className="kpi k-avg"><small>평균 객단가</small><b>{won(avg(k))}</b><Change cur={avg(k)} prev={avg(pk)} all={isAll} /></div>
        <div className="kpi k-ad"><small>총 광고비</small><b>{won(adTotal)}</b><span className="kchg flat">단지별 누적 (기간 무관)</span></div>
      </div>

      <div className="charts">
        <div className="chart wide">
          <h3>매출 추이 <small>시공일 기준 · 만원</small></h3>
          <ChartBox ariaLabel="매출 추이" config={{ type: 'bar', data: { labels: tr.map(b => b.label), datasets: [{ label: '매출(만원)', data: tr.map(b => Math.round(b.sales / 10000)), backgroundColor: SERIES[0], borderRadius: 4, maxBarThickness: 28 }] }, options: { ...legendOff, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 12 } }, y: { beginAtZero: true, grid: { color: GRID } } } } }} />
        </div>
        <div className="chart wide">
          <h3>예약 추이 <small>신청 건수</small></h3>
          <ChartBox ariaLabel="예약 추이" config={{ type: 'line', data: { labels: tr.map(b => b.label), datasets: [{ label: '예약', data: tr.map(b => b.booked), borderColor: SERIES[2], backgroundColor: 'rgba(27,175,122,.12)', fill: true, tension: .3, pointRadius: 3, borderWidth: 2 }] }, options: { ...legendOff, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 12 } }, y: yCount } } }} />
        </div>
        <div className="chart">
          <h3>단지별 매출 <small>시공일 기준</small></h3>
          {byApt.labels.length ? <ChartBox ariaLabel="단지별 매출" config={{ type: 'doughnut', data: { labels: byApt.labels, datasets: [{ data: byApt.values, backgroundColor: byApt.labels.map((_, i) => SERIES[i % SERIES.length]), borderWidth: 2, borderColor: '#fff' }] }, options: { cutout: '62%', plugins: { legend: { position: legendPos, labels: { boxWidth: 10, usePointStyle: true } }, tooltip: { callbacks: { label: c => ` ${c.label}: ${won(Number(c.raw))}` } } } } }} /> : <p className="empty small">기간 안에 시공 완료 건이 없습니다</p>}
        </div>
        <div className="chart">
          <h3>평형별 예약</h3>
          {bySize.labels.length ? <ChartBox ariaLabel="평형별 예약" config={{ type: 'doughnut', data: { labels: bySize.labels, datasets: [{ data: bySize.values, backgroundColor: bySize.labels.map((_, i) => SERIES[i % SERIES.length]), borderWidth: 2, borderColor: '#fff' }] }, options: { cutout: '62%', plugins: { legend: { position: legendPos, labels: { boxWidth: 10, usePointStyle: true } }, tooltip: { callbacks: { label: c => ` ${c.label}: ${c.raw}건` } } } } }} /> : <p className="empty small">기간 안에 예약이 없습니다</p>}
        </div>
        <div className="chart">
          <h3>기사별 실적 <small>정·부 시공 건수(시공일 기준)</small></h3>
          {byTech.labels.length ? <ChartBox ariaLabel="기사별 실적" config={{ type: 'bar', data: { labels: byTech.labels, datasets: [{ label: '정', data: byTech.lead, backgroundColor: SERIES[1], borderRadius: 4, maxBarThickness: 22 }, { label: '부', data: byTech.sub, backgroundColor: SERIES[4 % SERIES.length], borderRadius: 4, maxBarThickness: 22 }] }, options: { indexAxis: 'y', plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => ` ${c.dataset.label} ${c.raw}건${c.datasetIndex === 0 ? ` · 매출 ${won(byTech.sales[c.dataIndex])}` : ''}` } } }, scales: { x: { ...yCount, stacked: true }, y: { stacked: true, grid: { display: false } } } } }} /> : <p className="empty small">기간 안에 시공 완료 건이 없습니다</p>}
        </div>
        <div className="chart">
          <h3>요일별 예약 <small>희망일 기준</small></h3>
          <ChartBox ariaLabel="요일별 예약" config={{ type: 'bar', data: { labels: byDow.labels, datasets: [{ label: '예약', data: byDow.values, backgroundColor: SERIES[3], borderRadius: 4, maxBarThickness: 28 }] }, options: { ...legendOff, scales: { x: { grid: { display: false } }, y: yCount } } }} />
        </div>
      </div>

      <div className="chart table-card">
        <h3>최근 예약 현황 <small>최신 10건</small></h3>
        <div className="tablewrap">
          <table className="recent">
            <thead><tr><th>신청</th><th>주소</th><th>평형</th><th>희망 일시</th><th className="num">금액</th><th>상태</th></tr></thead>
            <tbody>
              {!recent.length && <tr><td colSpan={6} className="empty small">예약이 없습니다</td></tr>}
              {recent.map(r => (
                <tr key={r.id}>
                  <td>{fmtTs(r.submitted_at).slice(5, 16)}</td>
                  <td className="addr">{r.addr}</td>
                  <td>{(/(\d+\s*평형)/.exec(r.extras)?.[1]) ?? '—'}</td>
                  <td>{fmtWish(r.wish) || '—'}</td>
                  <td className="num">{priceOf(r) ? won(priceOf(r)) : '—'}</td>
                  <td><span className={'pill ' + pillCls(r.status)}>{r.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <h2 className="sec">단지별 현황 <small>시공 완료·매출은 {rg ? rg.label + ' 시공분' : '누적'} · 예약 중은 현재 미완료 건 · 광고비는 누적</small></h2>
      {apts && !cards.length && <div className="empty"><b>등록된 단지가 없습니다</b>설정 탭에서 단지를 추가하세요.</div>}
      <div className="aptcards">
        {cards.map(c => (
          <div key={c.key} className="aptcard" data-apt={c.name}>
            <div className="aptname">{c.name}{c.a ? (c.a.active ? '' : <span className="tag">접수 중지</span>) : <span className="tag">미등록 단지</span>}</div>
            {c.a ? (
              <dl className="aptinfo-list">
                <dt>주소</dt><dd>{c.a.address || '—'}</dd>
                <dt>세대 수</dt><dd>{c.a.households ? c.a.households.toLocaleString('ko-KR') + '세대' : '—'}</dd>
                <dt>준공연도</dt><dd>{c.a.built_year ? c.a.built_year + '년' : '—'}</dd>
                <dt>난방방식</dt><dd>{c.a.heating || '—'}</dd>
              </dl>
            ) : <p className="note">설정 탭에 없는 단지명으로 접수된 건입니다. 설정에서 같은 이름으로 단지를 등록하면 정보가 표시됩니다.</p>}
            <div className="aptkpi cnt">
              <div className="k-total"><small>총 접수</small><b>{c.k.total}건</b></div>
              <div className="k-booked"><small>예약 중</small><b>{c.k.booked}건</b></div>
              <div className="k-done"><small>시공 완료</small><b>{c.k.done}건</b></div>
            </div>
            <div className="aptkpi money">
              <div><small>매출</small><b>{won(c.k.sales)}</b></div>
              <div><small>광고비</small><b>{won(c.a?.ad_cost ?? 0)}</b></div>
            </div>
          </div>
        ))}
      </div>
      <p className="muted small">매출은 시공 완료 건의 받은 금액(없으면 평형 가격) 합계 · 위 지표의 총 예약은 기간 안에 들어온 모든 신청(완료 포함) · 단지별 현황의 예약 중은 지금 완료되지 않은 건(신규·접수완료·출동중), 시공 완료는 기간 안에 시공한 건, 총 접수 = 예약 중 + 시공 완료 · 평균 객단가 = 매출 ÷ 시공 건수 · 광고비는 설정 탭 단지 정보의 누적 금액</p>
    </section>
  );
}
