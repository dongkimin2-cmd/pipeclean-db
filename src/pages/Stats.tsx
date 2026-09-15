/** 관리자 · 현황 대시보드(#/stats)
 *  전체: 총 매출 · 총 광고비 · 총 예약 건수 · 총 시공 건수
 *  단지별 카드: 단지명 · 주소 · 세대 수 · 준공연도 · 난방방식(설정 탭에서 입력) + 단지 매출 · 예약 · 시공 · 광고비
 *  매출 = 시공 완료 건의 평형 가격("25평형(300,000원)") 합계 · 예약 = 삭제되지 않은 모든 신청(신규·출동중·완료) · 시공 = 완료 건 · 광고비 = 설정 탭의 단지별 누적 광고비 */
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useRequests } from '../lib/data';
import { mapQuery } from '../lib/format';
import type { Apartment, Request } from '../lib/types';
import { useUi } from '../lib/ui';

/** 신청 항목에서 가격(원) — "평형·가격: 25평형(300,000원)" → 300000, 없으면 0 */
export const priceOf = (r: Request) => { const m = /(\d[\d,]*)\s*원\)/.exec(r.extras); return m ? Number(m[1].replace(/,/g, '')) : 0; };
/** 주소에서 단지명(동·호수 제거) */
export const aptOf = (r: Request) => mapQuery(r.addr).trim();
export const won = (n: number) => n.toLocaleString('ko-KR') + '원';

interface Kpi { sales: number; booked: number; done: number }
function kpi(list: Request[]): Kpi {
  const done = list.filter(r => r.status === '완료');
  return { sales: done.reduce((s, r) => s + priceOf(r), 0), booked: list.length, done: done.length };
}

export default function Stats() {
  const { requests, loading, error } = useRequests();
  const { toast } = useUi();
  const [apts, setApts] = useState<Apartment[] | null>(null);
  useEffect(() => { api.adminListApartments().then(setApts).catch(e => toast('단지 목록 불러오기 실패: ' + e.message)); }, [requests.length]);   // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => requests.filter(r => !r.deleted_at), [requests]);
  const all = kpi(list);
  const adTotal = (apts ?? []).reduce((s, a) => s + (a.ad_cost || 0), 0);
  // 단지별: 등록된 단지(설정 탭) 순서대로 + 등록되지 않은 단지명이 신청에 있으면 뒤에 '미등록' 카드로
  const cards = useMemo(() => {
    const A = apts ?? [];
    const byApt = (name: string) => list.filter(r => r.addr === name || r.addr.startsWith(name + ' '));
    const known = A.map(a => ({ a, rs: byApt(a.name) }));
    const seen = new Set(known.flatMap(k => k.rs.map(r => r.id)));
    const rest = new Map<string, Request[]>();
    for (const r of list) if (!seen.has(r.id)) { const k = aptOf(r) || '(단지 미상)'; rest.set(k, [...(rest.get(k) ?? []), r]); }
    return [...known.map(k => ({ key: k.a.id, name: k.a.name, a: k.a as Apartment | null, k: kpi(k.rs) })),
      ...[...rest.entries()].sort((x, y) => x[0].localeCompare(y[0], 'ko')).map(([name, rs]) => ({ key: 'x' + name, name, a: null, k: kpi(rs) }))];
  }, [apts, list]);

  return (
    <section className="stats">
      <h2 className="sec">전체 현황</h2>
      <div className="kpis">
        <div className="kpi"><small>총 매출</small><b>{won(all.sales)}</b><span>시공 완료 건 가격 합계</span></div>
        <div className="kpi"><small>총 광고비</small><b>{won(adTotal)}</b><span>단지별 누적 광고비 합계</span></div>
        <div className="kpi"><small>총 예약 건수</small><b>{all.booked}<em>건</em></b><span>신규 · 출동 중 · 완료 포함</span></div>
        <div className="kpi"><small>총 시공 건수</small><b>{all.done}<em>건</em></b><span>완료 처리된 건</span></div>
      </div>
      {error && <p className="err">{error}</p>}
      {loading && !requests.length && <p className="muted">불러오는 중…</p>}

      <h2 className="sec">단지별 현황</h2>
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
            <div className="aptkpi">
              <div><small>매출</small><b>{won(c.k.sales)}</b></div>
              <div><small>예약</small><b>{c.k.booked}건</b></div>
              <div><small>시공</small><b>{c.k.done}건</b></div>
              <div><small>광고비</small><b>{won(c.a?.ad_cost ?? 0)}</b></div>
            </div>
          </div>
        ))}
      </div>
      <p className="muted small">매출은 시공 완료 건의 평형 가격 합계 · 광고비는 설정 탭 단지 정보의 누적 금액 · 예약은 삭제되지 않은 모든 신청</p>
    </section>
  );
}
