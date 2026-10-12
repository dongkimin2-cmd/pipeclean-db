/* 신청 목록 — 앱 전역에서 공유 (탭 배지·내 일정·신청 목록·완료 목록). 41차(v21): 기사 계정은 자기가 정·부로 지정된 건만 받음 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api';
import type { Apartment, Request } from './types';
import { useAuth } from './auth';

interface DataCtx { requests: Request[]; loading: boolean; error: string | null; reload: () => Promise<void> }
const Ctx = createContext<DataCtx>({ requests: [], loading: false, error: null, reload: async () => {} });
export const useRequests = () => useContext(Ctx);

/** 설정 탭에 등록된 단지 이름 전부(접수 중지 포함) — 통계 제외 판정(isOffBooks)용. 읽는 중·실패는 null(그동안은 제외하지 않음). 승인 사용자 읽기 */
export function useAptNames() {
  const [names, setNames] = useState<string[] | null>(null);
  useEffect(() => { api.adminListApartments().then(l => setNames(l.map(a => a.name))).catch(() => setNames(null)); }, []);
  return names;
}

/** 설정 탭에 등록된 단지 전부(접수 중지 포함) — 승인 사용자 읽기. 읽는 중·실패는 null */
export function useApts() {
  const [apts, setApts] = useState<Apartment[] | null>(null);
  useEffect(() => { api.adminListApartments().then(setApts).catch(() => setApts(null)); }, []);
  return apts;
}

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
