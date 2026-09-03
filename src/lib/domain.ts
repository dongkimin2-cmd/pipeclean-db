/** 탁도 등급·판정 규칙 — 목업(배관세척 결과)과 동일한 표시 규칙 */
import type { Record } from './types';

export const GRADE_LABELS = ['맑음', '살짝 흐림', '탁함', '매우 탁함(녹물)', '심각한 녹물'] as const;
/** 탁도(NTU) → 1~5 등급 */
export const gradeOf = (t: number) => (t <= 1 ? 1 : t <= 5 ? 2 : t <= 50 ? 3 : t <= 500 ? 4 : 5);
export const gradeLabel = (t: number) => GRADE_LABELS[gradeOf(t) - 1];

/** 수돗물 먹는물 수질기준 탁도 0.5 NTU / 난방수 권장 자율기준 10 NTU */
export const SUPPLY_LIMIT = 0.5;
export const HEATING_LIMIT = 10;

export interface SystemResult {
  key: 's' | 'h';
  name: string;
  dirty: number;
  clean: number;
  gradeBefore: number;
  gradeAfter: number;
  factorLine: string;   // "물이 약 N배 맑아졌습니다"
  pass: boolean;
  verdict: string;      // 기준 판정 문구
  tag: string;          // 짧은 배지 문구
}

function factorLine(dirty: number, clean: number): string {
  if (clean <= 0) return '';
  const f = Math.round(dirty / clean);
  if (f <= 1) return '';
  return f > 1000 ? '물이 1,000배 이상 맑아졌습니다' : `물이 약 ${f.toLocaleString()}배 맑아졌습니다`;
}

/** 기록에서 계통별 결과 도출 (입력된 계통만 반환) */
export function systemResults(r: Pick<Record, 's_dirty' | 's_clean' | 'h_dirty' | 'h_clean'>): SystemResult[] {
  const out: SystemResult[] = [];
  if (r.s_dirty !== null && r.s_clean !== null) {
    const clean = Number(r.s_clean), dirty = Number(r.s_dirty);
    const pass = clean <= SUPPLY_LIMIT;
    out.push({
      key: 's', name: '수도배관(급수)', dirty, clean,
      gradeBefore: gradeOf(dirty), gradeAfter: gradeOf(clean), factorLine: factorLine(dirty, clean), pass,
      verdict: pass ? `수돗물 법정 기준(${SUPPLY_LIMIT})보다 맑아요 — 목표 달성` : `수돗물 법정 기준(${SUPPLY_LIMIT}) 초과 — 재세척 권장`,
      tag: pass ? (clean <= 0.1 ? '좋음 · 목표 달성' : '보통 · 목표 달성') : '재세척 권장',
    });
  }
  if (r.h_dirty !== null && r.h_clean !== null) {
    const clean = Number(r.h_clean), dirty = Number(r.h_dirty);
    const pass = clean <= HEATING_LIMIT;
    out.push({
      key: 'h', name: '난방배관', dirty, clean,
      gradeBefore: gradeOf(dirty), gradeAfter: gradeOf(clean), factorLine: factorLine(dirty, clean), pass,
      verdict: pass ? `난방수 권장기준(자율기준 ${HEATING_LIMIT}) 이내 — 권장기준 충족` : `권장기준(${HEATING_LIMIT}) 초과 — 재세척 권장`,
      tag: pass ? '권장기준 충족' : '재세척 권장',
    });
  }
  return out;
}

/** 목업의 등급 칩 색 (1~5등급) */
export const GRADE_BG = ['#E3F0E8', '#EAF2DC', '#F7EBD4', '#F8E3D2', '#F6DEDA'];
export const GRADE_INK = ['#22633A', '#4F6B22', '#8A5A12', '#9A4A1E', '#96382E'];
