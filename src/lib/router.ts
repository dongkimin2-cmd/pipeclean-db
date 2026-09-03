import { useEffect, useState } from 'react';

/** 아주 작은 해시 라우터: "#/records/abc" → { path:'/records/abc', parts:['records','abc'] } */
export function useHash() {
  const read = () => (location.hash.replace(/^#/, '') || '/');
  const [path, setPath] = useState(read);
  useEffect(() => {
    const on = () => setPath(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return { path, parts: path.split('/').filter(Boolean) };
}

export function go(path: string) {
  if (location.hash.replace(/^#/, '') === path) return;
  location.hash = path;
  window.scrollTo(0, 0);
}
