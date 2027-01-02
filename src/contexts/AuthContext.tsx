'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import type { UserRole } from '@/types';
import { auth, isFirebaseConfigured } from '@/lib/firebase';

// ---------------------------------------------------------------------------
// Sign-in is Firebase Auth (email + password, or Google). Which businesses a
// person can open, and their role in each, comes from the server (/api/session),
// which reads membership documents. Nothing here grants access: Firestore rules
// and the API routes check membership again on every read and request.
// ---------------------------------------------------------------------------

export interface BusinessSummary {
  id: string;
  name: string;
  role: UserRole;
  historicalImport: boolean;
}

interface AuthUser {
  uid: string;
  role: UserRole;
  name: string;
  email: string;
  emailVerified: boolean;
}

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  mounted: boolean;
  businesses: BusinessSummary[];
  activeBusiness: BusinessSummary | null;
  sessionError: string;
  demoMode: boolean;
  demoAvailable: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  enterDemo: () => void;
  logout: () => void;
  switchBusiness: (businessId: string) => Promise<void>;
  refreshSession: () => Promise<void>;
  /** fetch() with the caller's Firebase ID token attached. */
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>;
  isOwner: boolean;
  isManager: boolean;
  canEdit: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

// Local sample data without Firebase is only offered outside production builds.
const DEMO_AVAILABLE = !isFirebaseConfigured && process.env.NODE_ENV !== 'production';
const DEMO_BUSINESS: BusinessSummary = { id: 'demo', name: 'Demo business', role: 'owner', historicalImport: true };

export function authErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-login-credentials':
      return 'Wrong email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Sign in instead.';
    case 'auth/weak-password':
      return 'Choose a password with at least 8 characters.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was cancelled.';
    case 'auth/network-request-failed':
      return 'No connection. Check your internet and try again.';
    default:
      return 'Could not sign in. Please try again.';
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [activeBusinessId, setActiveBusinessId] = useState<string | null>(null);
  const [sessionName, setSessionName] = useState('');
  const [sessionError, setSessionError] = useState('');
  const [loading, setLoading] = useState(false);
  const [mounted, setMounted] = useState(!isFirebaseConfigured);
  const [demoMode, setDemoMode] = useState(false);
  const userRef = useRef<FirebaseUser | null>(null);

  const apiFetch = useCallback(async (path: string, init?: RequestInit) => {
    const current = userRef.current;
    if (!current) throw new Error('Not signed in');
    const token = await current.getIdToken();
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${token}`);
    if (init?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    return fetch(path, { ...init, headers });
  }, []);

  const applySession = useCallback(async (res: Response) => {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setBusinesses([]);
      setActiveBusinessId(null);
      setSessionError(data.error || 'Could not load your account. Please try again.');
      return;
    }
    setSessionError('');
    setSessionName(data.name || '');
    setBusinesses(data.businesses || []);
    setActiveBusinessId(data.activeBusinessId || null);
  }, []);

  const refreshSession = useCallback(async () => {
    if (!userRef.current) return;
    try {
      await applySession(await apiFetch('/api/session'));
    } catch {
      setSessionError('Could not reach the server. Check your connection and try again.');
    }
  }, [apiFetch, applySession]);

  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, async (next) => {
      userRef.current = next;
      setFbUser(next);
      if (next) {
        await refreshSession();
      } else {
        setBusinesses([]);
        setActiveBusinessId(null);
        setSessionError('');
      }
      setMounted(true);
    });
  }, [refreshSession]);

  const run = useCallback(async (fn: () => Promise<void>) => {
    setLoading(true);
    try {
      await fn();
    } finally {
      setLoading(false);
    }
  }, []);

  const signIn = useCallback(
    (email: string, password: string) =>
      run(async () => {
        if (!auth) throw new Error('Firebase is not configured');
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }),
    [run]
  );

  const signUp = useCallback(
    (name: string, email: string, password: string) =>
      run(async () => {
        if (!auth) throw new Error('Firebase is not configured');
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (name.trim()) await updateProfile(cred.user, { displayName: name.trim() });
        // Invitations are only accepted for verified addresses.
        await sendEmailVerification(cred.user).catch(() => undefined);
      }),
    [run]
  );

  const signInWithGoogle = useCallback(
    () =>
      run(async () => {
        if (!auth) throw new Error('Firebase is not configured');
        await signInWithPopup(auth, new GoogleAuthProvider());
      }),
    [run]
  );

  const resetPassword = useCallback(async (email: string) => {
    if (!auth) throw new Error('Firebase is not configured');
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const resendVerification = useCallback(async () => {
    if (userRef.current) await sendEmailVerification(userRef.current);
  }, []);

  const clearLocalCaches = () => {
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('intellex_') || k.startsWith('adminlink_'))
        .forEach((k) => localStorage.removeItem(k));
    } catch {
      // storage unavailable
    }
  };

  const logout = useCallback(() => {
    clearLocalCaches(); // cached works must not stay on a shared device
    setDemoMode(false);
    if (auth) signOut(auth).catch(() => undefined);
  }, []);

  const switchBusiness = useCallback(
    async (businessId: string) => {
      if (demoMode) return;
      const res = await apiFetch('/api/session', { method: 'POST', body: JSON.stringify({ businessId }) });
      await applySession(res);
    },
    [apiFetch, applySession, demoMode]
  );

  const enterDemo = useCallback(() => {
    if (DEMO_AVAILABLE) setDemoMode(true);
  }, []);

  const activeBusiness = useMemo(() => {
    if (demoMode) return DEMO_BUSINESS;
    return businesses.find((b) => b.id === activeBusinessId) || null;
  }, [businesses, activeBusinessId, demoMode]);

  const user = useMemo<AuthUser | null>(() => {
    if (demoMode) return { uid: 'demo-user', role: 'owner', name: 'Demo', email: 'demo@localhost', emailVerified: true };
    if (!fbUser) return null;
    return {
      uid: fbUser.uid,
      role: activeBusiness?.role || 'viewer',
      name: fbUser.displayName || sessionName || (fbUser.email || '').split('@')[0] || 'User',
      email: fbUser.email || '',
      emailVerified: fbUser.emailVerified,
    };
  }, [fbUser, activeBusiness, sessionName, demoMode]);

  const role = activeBusiness?.role;
  const value: AuthContextType = {
    user,
    loading,
    mounted,
    businesses: demoMode ? [DEMO_BUSINESS] : businesses,
    activeBusiness,
    sessionError,
    demoMode,
    demoAvailable: DEMO_AVAILABLE,
    signIn,
    signUp,
    signInWithGoogle,
    resetPassword,
    resendVerification,
    enterDemo,
    logout,
    switchBusiness,
    refreshSession,
    apiFetch,
    isOwner: role === 'owner',
    isManager: role === 'manager',
    canEdit: role === 'owner' || role === 'manager',
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
