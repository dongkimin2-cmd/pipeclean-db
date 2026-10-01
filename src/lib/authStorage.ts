/** 로그인 유지(28차). 기본은 켜짐 — 세션을 localStorage 에 두어 브라우저를 닫아도 유지(Supabase 가 토큰을 자동 갱신).
 *  "로그인 유지" 를 끄면 sessionStorage 에 두어 탭을 닫으면 로그아웃. 설정값은 localStorage 'pc_keep' ('0' 이면 끔).
 *  Supabase 클라이언트는 앱 시작 때 한 번 만들어지므로, 어댑터가 저장할 때마다 현재 설정을 읽어 둘 중 하나에 씀 */
const KEY = 'pc_keep';
const safe = <T,>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };
export const keepLogin = () => safe(() => localStorage.getItem(KEY) !== '0', true);
export const setKeepLogin = (on: boolean) => safe(() => localStorage.setItem(KEY, on ? '1' : '0'), undefined);
export const authStorage = {
  getItem: (k: string) => safe(() => localStorage.getItem(k) ?? sessionStorage.getItem(k), null),
  setItem: (k: string, v: string) => safe(() => { if (keepLogin()) { localStorage.setItem(k, v); sessionStorage.removeItem(k); } else { sessionStorage.setItem(k, v); localStorage.removeItem(k); } }, undefined),
  removeItem: (k: string) => safe(() => { localStorage.removeItem(k); sessionStorage.removeItem(k); }, undefined),
};
