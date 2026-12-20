import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { getSupabase, isSupabaseConfigured } from '../services/supabaseClient';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
}

interface AuthResult {
  ok: boolean;
  error?: string;
  needsEmailConfirmation?: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  authToken: string | null;
  loading: boolean;
  signUp: (name: string, email: string, password: string) => Promise<AuthResult>;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signOut: () => Promise<void>;
}

const AUTH_TOKEN_KEY = 'cinora_auth_token_v1';
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const AuthContext = createContext<AuthContextValue | null>(null);

export function getStoredAuthToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

function setStoredAuthToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(() => getStoredAuthToken());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    if (isSupabaseConfigured) {
      const sb = getSupabase();
      sb.auth.getSession().then(({ data }) => {
        if (!active) return;
        const session = data.session;
        if (session?.user) {
          setUser({
            id: session.user.id,
            email: session.user.email || '',
            name:
              (session.user.user_metadata?.name as string) ||
              session.user.email?.split('@')[0] ||
              'Viewer',
          });
          setAuthToken(session.access_token);
        } else {
          setUser(null);
          setAuthToken(null);
        }
        setLoading(false);
      });

      const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
        if (!active) return;
        if (session?.user) {
          setUser({
            id: session.user.id,
            email: session.user.email || '',
            name:
              (session.user.user_metadata?.name as string) ||
              session.user.email?.split('@')[0] ||
              'Viewer',
          });
          setAuthToken(session.access_token);
        } else {
          setUser(null);
          setAuthToken(null);
        }
      });

      return () => {
        active = false;
        sub.subscription.unsubscribe();
      };
    }

    // Local Express + SQLite auth session check
    const token = getStoredAuthToken();
    if (!token) {
      setLoading(false);
      return;
    }

    fetch(`${API_BASE}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          setUser(data.user);
          setAuthToken(token);
        } else {
          setStoredAuthToken(null);
          setAuthToken(null);
          setUser(null);
        }
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const signUp = useCallback(async (name: string, email: string, password: string): Promise<AuthResult> => {
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 1) return { ok: false, error: 'Please enter your name.' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, error: 'Please enter a valid email address.' };
    }
    if (password.length < 6) {
      return { ok: false, error: 'Password must be at least 6 characters.' };
    }

    if (isSupabaseConfigured) {
      const sb = getSupabase();
      const { data, error } = await sb.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: { name: cleanName },
        },
      });
      if (error) return { ok: false, error: error.message };
      if (data.session?.user) {
        setUser({
          id: data.session.user.id,
          email: data.session.user.email || cleanEmail,
          name: cleanName,
        });
        setAuthToken(data.session.access_token);
        return { ok: true };
      }
      return { ok: true, needsEmailConfirmation: true };
    }

    try {
      const res = await fetch(`${API_BASE}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleanName, email: cleanEmail, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: data.error || 'Could not create account.' };
      setStoredAuthToken(data.token);
      setAuthToken(data.token);
      setUser(data.user);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Server unreachable. Please try again.' };
    }
  }, []);

  const signIn = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      return { ok: false, error: 'Enter both email and password.' };
    }

    if (isSupabaseConfigured) {
      const sb = getSupabase();
      const { data, error } = await sb.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) return { ok: false, error: error.message };
      if (data.session?.user) {
        setUser({
          id: data.session.user.id,
          email: data.session.user.email || cleanEmail,
          name:
            (data.session.user.user_metadata?.name as string) ||
            cleanEmail.split('@')[0],
        });
        setAuthToken(data.session.access_token);
        return { ok: true };
      }
      return { ok: false, error: 'Could not start session.' };
    }

    try {
      const res = await fetch(`${API_BASE}/api/auth/signin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: data.error || 'Invalid email or password.' };
      setStoredAuthToken(data.token);
      setAuthToken(data.token);
      setUser(data.user);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Server unreachable. Please try again.' };
    }
  }, []);

  const signOut = useCallback(async () => {
    if (isSupabaseConfigured) {
      await getSupabase().auth.signOut().catch(() => {});
    } else if (authToken) {
      await fetch(`${API_BASE}/api/auth/signout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      }).catch(() => {});
    }
    setStoredAuthToken(null);
    setAuthToken(null);
    setUser(null);
    try {
      localStorage.removeItem('cinesync_room_sessions_v1');
      localStorage.removeItem('cinesync_last_room_v1');
    } catch {
      // ignore
    }
  }, [authToken]);

  return (
    <AuthContext.Provider value={{ user, authToken, loading, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
