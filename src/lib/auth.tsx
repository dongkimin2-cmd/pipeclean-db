import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import type { Profile } from './types';

interface AuthCtx { me: Profile | null; loading: boolean; refresh: () => Promise<void>; signOut: () => Promise<void> }
const Ctx = createContext<AuthCtx>({ me: null, loading: true, refresh: async () => {}, signOut: async () => {} });
export const useAuth = () => useContext(Ctx);
export const useMe = () => useAuth().me!;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    api.getSession().then(p => { if (alive) { setMe(p); setLoading(false); } }).catch(() => setLoading(false));
    const off = api.onAuthChange(p => { if (alive) { setMe(p); setLoading(false); } });
    return () => { alive = false; off(); };
  }, []);

  const refresh = async () => { setMe(await api.refreshProfile()); };
  const signOut = async () => { await api.signOut(); setMe(null); };
  return <Ctx.Provider value={{ me, loading, refresh, signOut }}>{children}</Ctx.Provider>;
}
