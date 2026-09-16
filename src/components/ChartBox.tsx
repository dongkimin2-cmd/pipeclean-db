/** Chart.js 래퍼 — 현황 대시보드의 그래프(막대·선·도넛). config 가 바뀌면 다시 그림. 외부 참고 시안(깨집앱/analytics.html)의 차트 구성을 앱 팔레트로 옮긴 것 */
import { Chart, type ChartConfiguration, type ChartType } from 'chart.js/auto';
import { useEffect, useRef } from 'react';

/** 범주형 색(색약 검증 팔레트, 고정 순서) */
export const SERIES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7', '#e34948'];
export const GRID = 'rgba(15,35,60,.08)';
export const INK2 = '#5B6B7C';

Chart.defaults.font.family = "Pretendard, 'Pretendard Variable', system-ui, sans-serif";
Chart.defaults.font.size = 12;
Chart.defaults.color = INK2;

export default function ChartBox<T extends ChartType>({ config, height = 220, ariaLabel }: { config: ChartConfiguration<T>; height?: number; ariaLabel: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify(config.data);   // 데이터가 바뀔 때만 다시 그림
  useEffect(() => {
    if (!ref.current) return;
    const options = { responsive: true, maintainAspectRatio: false, animation: { duration: 250 }, ...(config.options ?? {}) } as ChartConfiguration<T>['options'];
    const c = new Chart(ref.current, { ...config, options });
    return () => c.destroy();
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="chartbox" style={{ height }}><canvas ref={ref} role="img" aria-label={ariaLabel} /></div>;
}
