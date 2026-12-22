import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, SESSION_EXPIRED_EVENT, setPreviewSessionToken } from '../api/client';
import type { PublicUser } from '../api/types';
import { hasPermission, Permission } from '../domain/permissions';

interface AuthState {
  status: 'loading' | 'anonymous' | 'authenticated';
  user: PublicUser | null;
  /** Shown on the login screen, e.g. after an idle timeout */
  notice: string | null;
  /** Shown when the initial /auth/me probe fails due to a network or server error */
  initError: string | null;
  retryInit(): void;
  login(username: string, password: string): Promise<void>;
  logout(): Promise<void>;
  changePassword(currentPassword: string, newPassword: string): Promise<void>;
  /** Reloads the signed-in user, e.g. after the role matrix changed what they may do */
  refreshUser(): Promise<void>;
  can(permission: Permission): boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthState['status']>('loading');
  const [user, setUser] = useState<PublicUser | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  // Only a session that existed can expire; the initial /auth/me probe must not show the notice
  const statusRef = useRef(status);
  statusRef.current = status;

  const probe = useCallback(() => {
    setInitError(null);
    setStatus('loading');
    api<{ user: PublicUser }>('GET', '/auth/me')
      .then(({ user }) => {
        setUser(user);
        setStatus('authenticated');
      })
      .catch((err) => {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setStatus('anonymous');
          return;
        }
        setInitError(err instanceof ApiError ? err.message : 'خطا در بررسی وضعیت نشست. اتصال شبکه را بررسی کنید.');
      });
  }, []);

  useEffect(() => {
    probe();
  }, [probe]);

  useEffect(() => {
    const onExpired = () => {
      if (statusRef.current !== 'authenticated') return;
      setUser(null);
      setStatus('anonymous');
      setNotice('نشست شما به دلیل عدم فعالیت یا انقضا پایان یافت. دوباره وارد شوید.');
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const res = await api<{ user: PublicUser; sessionToken?: string }>('POST', '/auth/login', { username, password });
    if (res.sessionToken) setPreviewSessionToken(res.sessionToken);
    setUser(res.user);
    setNotice(null);
    setStatus('authenticated');
  }, []);

  const logout = useCallback(async () => {
    await api('POST', '/auth/logout').catch((err) => {
      if (!(err instanceof ApiError)) throw err;
    });
    setPreviewSessionToken(null);
    setUser(null);
    setStatus('anonymous');
  }, []);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const res = await api<{ user: PublicUser }>('POST', '/auth/change-password', { currentPassword, newPassword });
    setUser(res.user);
  }, []);

  const refreshUser = useCallback(async () => {
    setUser((await api<{ user: PublicUser }>('GET', '/auth/me')).user);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      status,
      user,
      notice,
      initError,
      retryInit: probe,
      login,
      logout,
      changePassword,
      refreshUser,
      // The server sends what the user may do under the role matrix in force; the defaults only
      // stand in for a server that does not send it yet
      can: (permission) => !!user && (user.permissions ? user.permissions.includes(permission) : hasPermission(user.roles, permission)),
    }),
    [status, user, notice, initError, probe, login, logout, changePassword, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
