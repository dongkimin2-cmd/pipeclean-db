/* 신청 목록 — 앱 전역에서 공유 (탭 배지·진행 중·신청 목록) */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api';
import type { Request } from './types';
import { useAuth } from './auth';

interface DataCtx { requests: Request[]; loading: boolean; error: string | null; reload: () => Promise<void> }
const Ctx = createContext<DataCtx>({ requests: [], loading: false, error: null, reload: async () => {} });
export const useRequests = () => useContext(Ctx);

export function DataProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const [requests, setRequests] = useState<Request[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = !!me?.approved;

  const reload = useCallback(async () => {
    if (!active) return;
    setLoading(true);
    try { setRequests(await api.listRequests()); setError(null); }
    catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [active]);

  useEffect(() => {
    if (!active) { setRequests([]); return; }
    reload();
    const off = api.subscribeRequests(() => reload());
    const onVis = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { off(); document.removeEventListener('visibilitychange', onVis); };
  }, [active, reload]);

  const value = useMemo(() => ({ requests, loading, error, reload }), [requests, loading, error, reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
