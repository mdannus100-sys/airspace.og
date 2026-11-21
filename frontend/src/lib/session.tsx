"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { fetchSession } from "@/lib/api";
import type { SessionInfo, User } from "@/lib/types";

interface SessionState {
  user: User | null;
  loading: boolean;
  refresh: () => Promise<void>;
  setSession: (s: SessionInfo) => void;
}

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const s = await fetchSession();
      setUser(s.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo<SessionState>(
    () => ({ user, loading, refresh, setSession: (s) => setUser(s.user) }),
    [user, loading, refresh],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside <SessionProvider>");
  return ctx;
}
