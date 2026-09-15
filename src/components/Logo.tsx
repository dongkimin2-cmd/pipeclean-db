/** 홈케어 깨끗한집 로고(사용자 제공 이미지 public/logo.png — 워드마크+집 마크, 흰 배경은 투명 처리). 헤더·홈에서 씀.
 *  파비콘·홈 화면 아이콘은 같은 이미지의 집 마크 부분: public/favicon.png, icon-192.png, icon-512.png, apple-touch-icon.png */
export const APP_NAME = '홈케어 깨끗한집';
export function Logo({ height = 30 }: { height?: number }) {
  return <img className="applogo" src="/logo.png" alt={APP_NAME} height={height} style={{ height, width: 'auto', display: 'block', flex: 'none' }} />;
}

/** 체크 아이콘 — 탭바 아이콘과 같은 선형 스타일(둥근 끝, 굵기 2.2). 텍스트 ✓ 대신 씀 */
export function CheckIcon({ size = 14, stroke = 'currentColor', width = 2.6 }: { size?: number; stroke?: string; width?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
