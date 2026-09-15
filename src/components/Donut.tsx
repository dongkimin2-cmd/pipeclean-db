/** 원형(도넛) 그래프 — 외부 라이브러리 없이 SVG 로 그림. 현황 대시보드(Stats)에서 씀.
 *  색은 항목의 고정 순서(키 순)로 배정해 기간 필터를 바꿔도 같은 항목이 같은 색을 유지함. 범례에 건수·비율을 항상 표기(색만으로 구분하지 않음) */
import { useState } from 'react';

/** 범주형 팔레트 8색(색약 검증된 순서) — 9번째부터는 순환하지 않고 회색 '기타' 로 묶음 */
export const SERIES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7', '#e34948'];
export const OTHER = '#9AA3AE';

export interface Slice { key: string; label: string; count: number; color?: string }

export default function Donut({ title, slices, size = 156, empty = '표시할 신청이 없습니다' }: { title: string; slices: Slice[]; size?: number; empty?: string }) {
  const [hot, setHot] = useState<string | null>(null);
  const total = slices.reduce((s, x) => s + x.count, 0);
  const R = 50, r = 33;   // viewBox 120 기준 반지름
  const C = 2 * Math.PI * ((R + r) / 2);   // 링 중심선 둘레
  const w = R - r;
  let acc = 0;
  const arcs = slices.filter(s => s.count > 0).map((s, i) => {
    const frac = s.count / total; const len = C * frac; const off = C * acc; acc += frac;
    const gap = slices.filter(x => x.count > 0).length > 1 ? Math.min(2, len / 2) : 0;   // 조각 사이 2px 틈
    return { ...s, i, frac, len, off, gap };
  });
  return (
    <div className="donut" data-title={title}>
      <h3>{title}<span className="total">{total}건</span></h3>
      {total === 0 ? <p className="empty">{empty}</p> : (
        <div className="donut-body">
          <svg viewBox="0 0 120 120" width={size} height={size} role="img" aria-label={`${title} ${total}건`}>
            {arcs.map(a => (
              <circle key={a.key} cx="60" cy="60" r={(R + r) / 2} fill="none" stroke={a.color ?? OTHER} strokeWidth={hot === a.key ? w + 4 : w}
                strokeDasharray={`${Math.max(0, a.len - a.gap)} ${C - a.len + a.gap}`} strokeDashoffset={-a.off} transform="rotate(-90 60 60)"
                opacity={hot && hot !== a.key ? .35 : 1} onMouseEnter={() => setHot(a.key)} onMouseLeave={() => setHot(null)} style={{ transition: 'opacity .15s, stroke-width .15s' }}>
                <title>{`${a.label} ${a.count}건 (${Math.round(a.frac * 100)}%)`}</title>
              </circle>
            ))}
            <text x="60" y="57" textAnchor="middle" className="donut-n">{hot ? (arcs.find(a => a.key === hot)?.count ?? total) : total}</text>
            <text x="60" y="72" textAnchor="middle" className="donut-l">{hot ? (arcs.find(a => a.key === hot)?.label ?? '건') : '건'}</text>
          </svg>
          <ul className="legend">
            {slices.map(s => (
              <li key={s.key} className={hot === s.key ? 'hot' : ''} onMouseEnter={() => setHot(s.key)} onMouseLeave={() => setHot(null)}>
                <i style={{ background: s.color ?? OTHER }} /><span className="lab">{s.label}</span>
                <b>{s.count}</b><small>{total ? Math.round(s.count / total * 100) : 0}%</small>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
