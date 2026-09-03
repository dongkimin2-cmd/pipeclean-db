/* 토스트·확인창 — 앱 전역 훅 */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

interface ConfirmReq { msg: string; yes: string; resolve: (ok: boolean) => void }
interface UiCtx { toast: (m: string) => void; confirm: (msg: string, yes?: string) => Promise<boolean> }

const Ctx = createContext<UiCtx>({ toast: () => {}, confirm: async () => false });
export const useUi = () => useContext(Ctx);

export function UiProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [cf, setCf] = useState<ConfirmReq | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const toast = useCallback((m: string) => {
    setMsg(m); window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(null), 2000);
  }, []);
  const confirm = useCallback((m: string, yes = '삭제') => new Promise<boolean>(resolve => setCf({ msg: m, yes, resolve })), []);
  const answer = (ok: boolean) => { cf?.resolve(ok); setCf(null); };
  const value = useMemo(() => ({ toast, confirm }), [toast, confirm]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className={'toast' + (msg ? ' show' : '')} role="status">{msg}</div>
      {cf && (
        <div className="modal" onClick={e => { if (e.target === e.currentTarget) answer(false); }} onKeyDown={e => { if (e.key === 'Escape') answer(false); }}>
          <div className="sheet" role="dialog" aria-modal="true">
            <p>{cf.msg}</p>
            <div className="row">
              <button className="btn ghost" onClick={() => answer(false)}>취소</button>
              <button className="btn danger" autoFocus onClick={() => answer(true)}>{cf.yes}</button>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}
