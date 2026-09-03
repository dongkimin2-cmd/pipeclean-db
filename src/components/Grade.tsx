import { GRADE_BG, GRADE_INK, GRADE_LABELS } from '../lib/domain';

/** 탁도 등급 칩 (1~5) — 목업과 동일한 색 */
export default function Grade({ n }: { n: number }) {
  const i = Math.min(5, Math.max(1, n)) - 1;
  return (
    <span className="gchip" style={{ background: GRADE_BG[i], color: GRADE_INK[i] }}>
      {i + 1}등급 · {GRADE_LABELS[i]}
    </span>
  );
}
