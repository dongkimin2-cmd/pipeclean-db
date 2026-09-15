/** 관리자 · 신청 현황 대시보드(#/stats) — 단지별 · 평형별(10평 단위) · 요일별 · 시간대별 · 신청 유입을 원형 그래프로.
 *  대상: 삭제되지 않은 모든 신청(신규·출동중·완료 포함), 기간은 신청일(submitted_at) 기준. 데이터는 DataProvider 의 목록을 그대로 씀(추가 조회 없음) */
import { useMemo, useState } from 'react';
import Donut, { OTHER, SERIES, type Slice } from '../components/Donut';
import { TIMES } from '../components/RequestFields';
import { useRequests } from '../lib/data';
import { dow, mapQuery } from '../lib/format';
import type { Request } from '../lib/types';

type Period = 'all' | 'month' | '3m' | 'year';
const PERIODS: [Period, string][] = [['all', '전체'], ['month', '이번 달'], ['3m', '최근 3개월'], ['year', '올해']];
const DOWS = ['월', '화', '수', '목', '금', '토', '일'];
const SOURCE_LABEL: Record<Request['source'], string> = { web: '웹 앱', form: '구글 폼', manual: '수동 추가' };
const NA = '미지정';

function since(p: Period): Date | null {
  const d = new Date();
  if (p === 'month') return new Date(d.getFullYear(), d.getMonth(), 1);
  if (p === '3m') return new Date(d.getFullYear(), d.getMonth() - 3, d.getDate());
  if (p === 'year') return new Date(d.getFullYear(), 0, 1);
  return null;
}

/** 단지명: 주소에서 동·호수를 뗀 부분 */
export const aptOf = (r: Request) => mapQuery(r.addr).trim() || NA;
/** 평형대: 항목의 "25평형" → "20평대" (없으면 미지정) */
export const sizeBandOf = (r: Request) => { const m = /(\d+)\s*평형/.exec(r.extras); return m ? `${Math.floor(Number(m[1]) / 10) * 10}평대` : NA; };
/** 희망일 요일 */
export const dowOf = (r: Request) => dow(r.wish.slice(0, 10)) || NA;
/** 희망 시간대(9:00~11:00 등 4개, 그 외 형식은 '기타') */
export const timeOf = (r: Request) => { const t = r.wish.trim().slice(10).trim(); return !t ? NA : TIMES.includes(t) ? t : '기타'; };

/** 항목별 건수 → 조각 목록. order = 항목의 고정 순서(전체 목록 기준) — 색은 order 의 자리로 배정해 기간을 바꿔 항목이 빠져도 남은 항목 색이 안 바뀜.
 *  order 에 없는 항목은 뒤에 회색(미지정·기타), 9번째 이후 항목은 '기타' 로 묶음 */
function slicesOf(list: Request[], keyOf: (r: Request) => string, order: string[], labelOf: (k: string) => string = k => k): Slice[] {
  const n = new Map<string, number>();
  for (const r of list) { const k = keyOf(r); n.set(k, (n.get(k) ?? 0) + 1); }
  const keys = order.filter(k => n.has(k)).concat([...n.keys()].filter(k => !order.includes(k)).sort());
  const out: Slice[] = []; let other = 0;
  for (const k of keys) {
    const c = n.get(k)!; const ci = order.indexOf(k);
    if (ci < 0) { out.push({ key: k, label: labelOf(k), count: c, color: OTHER }); continue; }
    if (ci < SERIES.length) out.push({ key: k, label: labelOf(k), count: c, color: SERIES[ci] });
    else other += c;
  }
  if (other) out.push({ key: '__other', label: '기타', count: other, color: OTHER });
  return out;
}

export default function Stats() {
  const { requests, loading, error } = useRequests();
  const [period, setPeriod] = useState<Period>('all');
  const list = useMemo(() => {
    const from = since(period);
    return requests.filter(r => !r.deleted_at && (!from || new Date(r.submitted_at) >= from));
  }, [requests, period]);
  // 색 고정용 항목 순서는 기간과 무관하게 전체 목록에서 뽑음(단지 이름순, 평형 작은 순)
  const aptOrder = useMemo(() => [...new Set(requests.map(aptOf))].filter(k => k !== NA).sort((a, b) => a.localeCompare(b, 'ko')), [requests]);
  const sizeOrder = useMemo(() => [...new Set(requests.map(sizeBandOf))].filter(k => k !== NA).sort((a, b) => parseInt(a) - parseInt(b)), [requests]);
  const st = (s: Request['status']) => list.filter(r => r.status === s).length;

  return (
    <section className="stats">
      <div className="filters">
        {PERIODS.map(([k, label]) => <button key={k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{label}</button>)}
      </div>
      <div className="stat">
        <div><b>{list.length}</b><small>신청 전체</small></div>
        <div className="new"><b>{st('신규')}</b><small>신규</small></div>
        <div className="go"><b>{st('출동중')}</b><small>출동 중</small></div>
        <div><b>{st('완료')}</b><small>완료</small></div>
      </div>
      {error && <p className="err">{error}</p>}
      {loading && !requests.length && <p className="muted">불러오는 중…</p>}
      <div className="donuts">
        <Donut title="단지별 신청" slices={slicesOf(list, aptOf, aptOrder)} />
        <Donut title="평형별 신청" slices={slicesOf(list, sizeBandOf, sizeOrder)} />
        <Donut title="요일별 신청" slices={slicesOf(list, dowOf, DOWS, k => k === NA ? NA : k + '요일')} />
        <Donut title="시간대별 신청" slices={slicesOf(list, timeOf, TIMES)} />
        <Donut title="신청 유입" slices={slicesOf(list, r => r.source, ['web', 'form', 'manual'], k => SOURCE_LABEL[k as Request['source']] ?? k)} />
      </div>
      <p className="muted small">신청일 기준 · 신규·출동 중·완료 건 모두 포함 · 평형은 10평 단위, 요일·시간대는 희망 일시 기준</p>
    </section>
  );
}
