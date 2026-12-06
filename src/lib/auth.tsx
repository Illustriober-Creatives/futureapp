import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";

export interface AuthUser {
  id: string;
  email: string;
}

interface AuthCtx {
  user: AuthUser | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<AuthUser>;
  signUp: (email: string, password: string, displayName?: string) => Promise<AuthUser>;
  signOut: () => Promise<void>;
}

const notReady = async (): Promise<never> => {
  throw new Error("Auth is not ready");
};

const Ctx = createContext<AuthCtx>({
  user: null,
  loading: true,
  signIn: notReady,
  signUp: notReady,
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();

  useEffect(() => {
    api
      .get<{ user: AuthUser }>("/api/auth/me")
      .then((r) => setUser(r.user))
      .catch((e) => {
        if (!(e instanceof ApiError && e.status === 401)) console.error(e);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const r = await api.post<{ user: AuthUser }>("/api/auth/login", { email, password });
      queryClient.clear();
      setUser(r.user);
      return r.user;
    },
    [queryClient],
  );

  const signUp = useCallback(
    async (email: string, password: string, displayName?: string) => {
      const r = await api.post<{ user: AuthUser }>("/api/auth/signup", {
        email,
        password,
        display_name: displayName || undefined,
      });
      queryClient.clear();
      setUser(r.user);
      return r.user;
    },
    [queryClient],
  );

  const signOut = useCallback(async () => {
    await api.post("/api/auth/logout");
    queryClient.clear();
    setUser(null);
  }, [queryClient]);

  return <Ctx.Provider value={{ user, loading, signIn, signUp, signOut }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
