"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { ApiError, authApi, getErrorMessage } from "@/lib/api";
import type { AuthUser } from "@/lib/types";

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  sessionError: string | null;
  refresh: () => Promise<AuthUser | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  // `undefined` means "we have not loaded a session yet". Once a user ID has
  // been seen, switching to a different account (or signing out) wipes cached
  // queries so one user never sees another user's rooms.
  const userIdRef = useRef<string | null | undefined>(undefined);
  const mountedRef = useRef(true);

  const applyUser = useCallback(
    (next: AuthUser | null) => {
      const nextId = next?.id ?? null;

      if (userIdRef.current !== undefined && userIdRef.current !== nextId) {
        queryClient.clear();
      }

      userIdRef.current = nextId;
      setUser(next);
    },
    [queryClient],
  );

  const refresh = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const next = await authApi.me();
      if (mountedRef.current) {
        applyUser(next);
        setSessionError(null);
      }
      return next;
    } catch (error) {
      if (mountedRef.current) {
        if (error instanceof ApiError && error.status === 401) {
          applyUser(null);
          setSessionError(null);
        } else {
          setSessionError(getErrorMessage(error));
        }
      }
      return null;
    } finally {
      if (mountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [applyUser]);

  useEffect(() => {
    mountedRef.current = true;
    void refresh();

    return () => {
      mountedRef.current = false;
    };
  }, [refresh]);

  const signOut = useCallback(async () => {
    try {
      await authApi.signOut();
    } catch (error) {
      // Even if the API call fails, clear local state so the user is not stuck
      // in a half-signed-in UI. The session cookie will simply expire.
      if (!(error instanceof ApiError)) {
        throw error;
      }
    } finally {
      applyUser(null);
      queryClient.clear();
      userIdRef.current = null;
    }
  }, [applyUser, queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({ user, isLoading, sessionError, refresh, signOut }),
    [user, isLoading, sessionError, refresh, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return context;
}
