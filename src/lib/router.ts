import { useEffect, useState } from 'react';

/**
 * 아주 작은 해시 라우터: "#/records/abc?src=qr" → { path:'/records/abc', parts:['records','abc'], query:{src:'qr'} }
 * 물음표 뒤(홍보물 QR 의 ?src=… 등)는 path 에서 떼어 query 로 넘긴다.
 */
export function useHash() {
  const read = () => (location.hash.replace(/^#/, '') || '/');
  const [raw, setRaw] = useState(read);
  useEffect(() => {
    const on = () => setRaw(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const qi = raw.indexOf('?');
  const path = qi < 0 ? raw : raw.slice(0, qi);
  const query: Record<string, string> = {};
  if (qi >= 0) new URLSearchParams(raw.slice(qi + 1)).forEach((v, k) => { query[k] = v; });
  return { path, parts: path.split('/').filter(Boolean), query };
}

export function go(path: string) {
  if (location.hash.replace(/^#/, '') === path) return;
  location.hash = path;
  window.scrollTo(0, 0);
}
