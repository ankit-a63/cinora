import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  updateProfile,
} from 'firebase/auth';
import { getFirebaseAuth, isFirebaseConfigured } from '../services/firebaseClient';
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

function getStoredAuthToken(): string | null {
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

function friendlyFirebaseError(err: any): string {
  const code = err?.code || '';
  if (code === 'auth/email-already-in-use') return 'An account with this email already exists.';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Invalid email or password.';
  }
  if (code === 'auth/weak-password') return 'Password must be at least 6 characters.';
  if (code === 'auth/invalid-email') return 'Please enter a valid email address.';
  if (code === 'auth/operation-not-allowed') {
    return 'Enable Email/Password sign-in in Firebase Console -> Authentication -> Sign-in method.';
  }
  if (code === 'auth/too-many-requests') return 'Too many attempts. Please wait a minute and try again.';
  return err?.message || 'Authentication failed.';
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(() => getStoredAuthToken());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    // 1. Firebase Auth mode (recommended for Vercel!)
    if (isFirebaseConfigured) {
      const auth = getFirebaseAuth();
      const unsub = onAuthStateChanged(auth, async (fbUser) => {
        if (!active) return;
        if (fbUser) {
          const token = await fbUser.getIdToken().catch(() => null);
          setUser({
            id: fbUser.uid,
            email: fbUser.email || '',
            name: fbUser.displayName || fbUser.email?.split('@')[0] || 'Viewer',
          });
          setAuthToken(token);
        } else {
          setUser(null);
          setAuthToken(null);
        }
        setLoading(false);
      });
      return () => {
        active = false;
        unsub();
      };
    }

    // 2. Supabase Auth mode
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

    // 3. Local Express + SQLite auth mode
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
        if (active) setUser(null);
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

    if (isFirebaseConfigured) {
      try {
        const auth = getFirebaseAuth();
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await updateProfile(cred.user, { displayName: cleanName });
        const token = await cred.user.getIdToken();
        setUser({ id: cred.user.uid, email: cleanEmail, name: cleanName });
        setAuthToken(token);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: friendlyFirebaseError(err) };
      }
    }

    if (isSupabaseConfigured) {
      const sb = getSupabase();
      const { data, error } = await sb.auth.signUp({
        email: cleanEmail,
        password,
        options: { data: { name: cleanName } },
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
      const data = await res.json().catch(() => null);
      if (!data) {
        return {
          ok: false,
          error:
            'Cloud database not connected yet. Add VITE_FIREBASE_* keys in Vercel Environment Variables and redeploy.',
        };
      }
      if (!res.ok) return { ok: false, error: data.error || 'Could not create account.' };
      setStoredAuthToken(data.token);
      setAuthToken(data.token);
      setUser(data.user);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Server unreachable. Add Firebase keys or start the local server.' };
    }
  }, []);

  const signIn = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      return { ok: false, error: 'Enter both email and password.' };
    }

    if (isFirebaseConfigured) {
      try {
        const auth = getFirebaseAuth();
        const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        const token = await cred.user.getIdToken();
        setUser({
          id: cred.user.uid,
          email: cred.user.email || cleanEmail,
          name: cred.user.displayName || cleanEmail.split('@')[0],
        });
        setAuthToken(token);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: friendlyFirebaseError(err) };
      }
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
      const data = await res.json().catch(() => null);
      if (!data) {
        return {
          ok: false,
          error:
            'Cloud database not connected yet. Add VITE_FIREBASE_* keys in Vercel Environment Variables and redeploy.',
        };
      }
      if (!res.ok) return { ok: false, error: data.error || 'Invalid email or password.' };
      setStoredAuthToken(data.token);
      setAuthToken(data.token);
      setUser(data.user);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Server unreachable. Add Firebase keys or start the local server.' };
    }
  }, []);

  const signOut = useCallback(async () => {
    if (isFirebaseConfigured) {
      await fbSignOut(getFirebaseAuth()).catch(() => {});
    } else if (isSupabaseConfigured) {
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
