const pad = (n: number) => String(n).padStart(2, '0');

/** 오늘 날짜 (기기 로컬 기준) YYYY-MM-DD */
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** ISO 시각 → "YYYY-MM-DD HH:MM" (로컬) */
export const fmtTs = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso); if (isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** 소수 1자리, 없으면 — */
export const f1 = (v: number | string | null | undefined) => (v === null || v === undefined || v === '') ? '—' : Number(v).toFixed(1);
export const f0 = (v: number | string | null | undefined) => (v === null || v === undefined || v === '') ? '—' : Number(v).toFixed(0);

export const num = (v: string) => { const n = parseFloat(v); return isNaN(n) ? null : n; };
export const pct = (b: number | null, a: number | null) => (b !== null && a !== null && b > 0) ? Math.max(0, (b - a) / b * 100) : null;
export const flowRec = (qb: number | null, qa: number | null) => (qb && qa) ? qa / qb * 100 : null;

export const telHref = (p: string | null | undefined) => 'tel:' + String(p ?? '').replace(/[^0-9+]/g, '');
/** 숫자만 남긴 번호를 010-1234-5678 꼴로 (10자리는 02-123-4567/010-123-4567, 그 외는 입력 그대로) */
export const fmtPhone = (digits: string) => {
  if (digits.length === 11) return digits.replace(/(\d{3})(\d{4})(\d{4})/, '$1-$2-$3');
  if (digits.length === 10) return digits.startsWith('02') ? digits.replace(/(\d{2})(\d{4})(\d{4})/, '$1-$2-$3') : digits.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3');
  return digits;
};
/** 지도 검색용 주소: 동·호수를 떼어 단지/건물 이름까지만 검색 (카카오맵이 동·호수를 못 찾는 문제 대응) */
export const mapQuery = (addr: string) => {
  const t = addr.replace(/\s*\d+\s*동(\s*\d+\s*호)?\s*$/, '').replace(/\s*\d+\s*호\s*$/, '').replace(/\s*\d+\s*-\s*\d+\s*$/, '').trim();
  return t || addr;
};
export const mapHref = (addr: string) => 'https://map.kakao.com/link/search/' + encodeURIComponent(mapQuery(addr));
export const avg = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
