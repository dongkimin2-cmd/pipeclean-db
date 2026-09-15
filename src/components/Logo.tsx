/** 배청고 로고 마크(시안 A · 파이프 속 물방울) — 헤더·홈·로그인에서 씀. 파비콘·앱 아이콘은 public/favicon.svg, icon.svg */
export function LogoMark({ size = 26, plain }: { size?: number; plain?: boolean }) {
  // plain: 배경 없이 파랑 마크만 (밝은 배경 위 작은 크기용)
  return plain ? (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
      <circle cx="50" cy="50" r="36" fill="none" stroke="#1553A8" strokeWidth="10" strokeOpacity=".25" />
      <path d="M50 26c-9 13-17 21-17 31a17 17 0 0 0 34 0c0-10-8-18-17-31z" fill="#1F7AE0" />
    </svg>
  ) : (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
      <defs><linearGradient id="bcg-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1F7AE0" /><stop offset="1" stopColor="#1553A8" /></linearGradient></defs>
      <rect width="100" height="100" rx="30" fill="url(#bcg-g)" />
      <circle cx="50" cy="50" r="30" fill="none" stroke="#fff" strokeWidth="7.5" strokeOpacity=".28" />
      <path d="M50 30c-7.5 10.8-14 17.5-14 25.8a14 14 0 0 0 28 0C64 47.5 57.5 40.8 50 30z" fill="#fff" />
      <path d="M43.4 55.8a6.6 6.6 0 0 0 4.1 6.6" fill="none" stroke="#1F7AE0" strokeWidth="2.9" strokeLinecap="round" />
    </svg>
  );
}

/** 체크 아이콘 — 탭바 아이콘과 같은 선형 스타일(둥근 끝, 굵기 2.2). 텍스트 ✓ 대신 씀 */
export function CheckIcon({ size = 14, stroke = 'currentColor', width = 2.6 }: { size?: number; stroke?: string; width?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
