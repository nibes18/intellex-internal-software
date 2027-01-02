'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { authErrorMessage, useAuth } from '@/contexts/AuthContext';
import { isFirebaseConfigured } from '@/lib/firebase';
import { Eye, EyeOff, Loader2 } from 'lucide-react';

type Mode = 'signin' | 'signup' | 'reset';

export default function LoginPage() {
  const { user, mounted, loading, signIn, signUp, signInWithGoogle, resetPassword, demoAvailable, enterDemo } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (mounted && user) router.replace('/owner');
  }, [mounted, user, router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      if (mode === 'reset') {
        await resetPassword(email);
        setNotice('If an account exists for that email, a reset link is on its way.');
        return;
      }
      if (mode === 'signup') {
        if (password.length < 8) {
          setError('Choose a password with at least 8 characters.');
          return;
        }
        await signUp(name, email, password);
      } else {
        await signIn(email, password);
      }
    } catch (err) {
      if (mode === 'reset') setNotice('If an account exists for that email, a reset link is on its way.');
      else setError(authErrorMessage(err));
    }
  };

  const google = async () => {
    setError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(authErrorMessage(err));
    }
  };

  const inputClass =
    'w-full h-12 px-4 rounded-xl bg-ix-surface border border-ix-border text-ix-text placeholder:text-ix-text-muted focus:border-ix-green focus:ring-0 focus:outline-none transition-colors text-sm';
  const labelClass = 'block text-xs font-semibold text-ix-text-secondary uppercase tracking-wider mb-1.5';

  return (
    <div className="min-h-screen bg-ix-bg flex items-center justify-center p-6">
      <div className="w-full max-w-sm animate-fade-in">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-ix-green-dim border border-ix-green/20 mb-4 shadow-lg shadow-ix-green/10">
            <div className="w-8 h-8 rounded-lg bg-ix-green flex items-center justify-center font-bold text-ix-bg text-sm">AL</div>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">AdminLink</h1>
          <p className="text-ix-text-secondary text-xs mt-1 tracking-widest uppercase font-semibold">
            {mode === 'signup' ? 'Create your account' : mode === 'reset' ? 'Reset your password' : 'Sign in to your business'}
          </p>
        </div>

        {!isFirebaseConfigured ? (
          <div className="space-y-4">
            <p className="text-sm text-ix-text-secondary rounded-xl border border-ix-border bg-ix-surface p-4">
              Sign-in isn&apos;t set up on this deployment yet. Add the Firebase settings listed in the README, then reload.
            </p>
            {demoAvailable && (
              <button
                onClick={() => {
                  enterDemo();
                  router.push('/owner');
                }}
                className="w-full h-12 rounded-xl bg-ix-green text-ix-bg font-semibold text-sm hover:bg-ix-green-hover transition-all"
              >
                Open with sample data
              </button>
            )}
          </div>
        ) : (
          <>
            <form onSubmit={submit} className="space-y-4">
              {mode === 'signup' && (
                <div>
                  <label htmlFor="name" className={labelClass}>Your name</label>
                  <input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className={inputClass} />
                </div>
              )}
              <div>
                <label htmlFor="email" className={labelClass}>Email</label>
                <input
                  id="email" type="email" required value={email} autoComplete="email" autoFocus
                  onChange={(e) => { setEmail(e.target.value); setError(''); }}
                  placeholder="you@company.com" className={inputClass}
                />
              </div>
              {mode !== 'reset' && (
                <div>
                  <label htmlFor="password" className={labelClass}>Password</label>
                  <div className="relative">
                    <input
                      id="password" type={showPassword ? 'text' : 'password'} required value={password}
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      onChange={(e) => { setPassword(e.target.value); setError(''); }}
                      className={`${inputClass} pr-12`}
                    />
                    <button
                      type="button" onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-ix-text-muted hover:text-ix-text transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {error && <p role="alert" className="text-ix-danger text-xs px-1">{error}</p>}
              {notice && <p role="status" className="text-ix-green text-xs px-1">{notice}</p>}

              <button
                type="submit" disabled={loading}
                className="w-full h-12 rounded-xl bg-ix-green text-ix-bg font-semibold text-sm hover:bg-ix-green-hover disabled:opacity-40 disabled:cursor-not-allowed transition-all active:scale-[0.98] flex items-center justify-center gap-2"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                {mode === 'signup' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'}
              </button>
            </form>

            {mode !== 'reset' && (
              <button
                onClick={google} disabled={loading}
                className="mt-3 w-full h-12 rounded-xl border border-ix-border bg-ix-surface text-ix-text font-medium text-sm hover:border-ix-border-light disabled:opacity-40 transition-colors"
              >
                Continue with Google
              </button>
            )}

            <div className="mt-6 flex items-center justify-between text-xs text-ix-text-secondary">
              {mode === 'signin' ? (
                <>
                  <button onClick={() => { setMode('reset'); setError(''); }} className="hover:text-ix-text">Forgot password?</button>
                  <button onClick={() => { setMode('signup'); setError(''); }} className="hover:text-ix-text">Create account</button>
                </>
              ) : (
                <button onClick={() => { setMode('signin'); setError(''); setNotice(''); }} className="hover:text-ix-text">
                  Back to sign in
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
