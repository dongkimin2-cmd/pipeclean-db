/** 탁도 기준 — 등급·배수 없이 기준값과 세정 후 수치의 비교(미만/동일/초과)만 표시 (사용자 결정, 2026-09-04) */
import type { RecordInput } from './types';

/** 수돗물 먹는물 수질기준 탁도 0.5 NTU 이하 / 난방수 권장 자율기준 10 NTU 이하 */
export const SUPPLY_LIMIT = 0.5;
export const HEATING_LIMIT = 10;

export interface SystemResult {
  key: 's' | 'h';
  name: string;
  dirty: number;
  clean: number;
  limit: number;
  standard: string;     // "수돗물 탁도 법정기준 0.5 NTU 이하"
  pass: boolean;        // 세정 후 탁도가 기준 이하
  compare: string;      // "기준 미만" | "기준과 동일" | "기준 초과"
}

/** 세정 후 탁도를 기준과 비교 — 미만 / 동일 / 초과 */
export function compareToLimit(clean: number, limit: number): { pass: boolean; compare: string } {
  if (clean < limit) return { pass: true, compare: '기준 미만' };
  if (clean === limit) return { pass: true, compare: '기준과 동일' };
  return { pass: false, compare: '기준 초과' };
}

/** 기록에서 계통별 결과 도출 (입력된 계통만 반환) */
export function systemResults(r: Pick<RecordInput, 's_dirty' | 's_clean' | 'h_dirty' | 'h_clean'>): SystemResult[] {
  const out: SystemResult[] = [];
  if (r.s_dirty !== null && r.s_clean !== null) {
    const clean = Number(r.s_clean);
    out.push({ key: 's', name: '수도배관(급수)', dirty: Number(r.s_dirty), clean, limit: SUPPLY_LIMIT,
      standard: `수돗물 탁도 법정기준 ${SUPPLY_LIMIT} NTU 이하`, ...compareToLimit(clean, SUPPLY_LIMIT) });
  }
  if (r.h_dirty !== null && r.h_clean !== null) {
    const clean = Number(r.h_clean);
    out.push({ key: 'h', name: '난방배관', dirty: Number(r.h_dirty), clean, limit: HEATING_LIMIT,
      standard: `난방수 권장기준 ${HEATING_LIMIT} NTU 이하`, ...compareToLimit(clean, HEATING_LIMIT) });
  }
  return out;
}
