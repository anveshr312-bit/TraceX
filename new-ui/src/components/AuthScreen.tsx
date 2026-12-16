import { useState, type FormEvent } from 'react';
import { ArrowUpRight, Lock, LogIn } from 'lucide-react';
import { ApiError, apiClient } from '../api/client';
import type { AuthMeResponse } from '../types/forensics';

interface AuthScreenProps {
  onSuccess: (user: AuthMeResponse) => void;
  isLocalSandbox: boolean;
}

export function AuthScreen({ onSuccess, isLocalSandbox }: AuthScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const performLogin = async (user: string, pass: string) => {
    setError(null);
    setSubmitting(true);
    try {
      const authed = await apiClient.login(user, pass);
      onSuccess(authed);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.detail || 'Authentication failed.');
      } else {
        setError('Unable to reach authentication service.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setError('Enter both username and password.');
      return;
    }
    await performLogin(trimmedUser, password);
  };

  const handleOneClickLogin = async () => {
    await performLogin('admin', 'admin123');
  };

  return (
    <main className="min-h-screen w-full bg-[var(--background)] text-[var(--text)] flex items-center justify-center p-4 sm:p-8 overflow-y-auto">
      <div className="w-full max-w-[920px] grid grid-cols-1 md:grid-cols-12 rounded-[22px] overflow-hidden border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-[0_24px_64px_color-mix(in_srgb,var(--text)_10%,transparent)]">
        {/* Left Editorial Showcase (mirrors workspace dark-ink rail + Fibonacci violet & gold cards) */}
        <section className="md:col-span-5 bg-[var(--text)] text-[var(--background)] p-7 sm:p-8 flex flex-col justify-between gap-8">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-[10px] bg-[var(--primary)] text-[var(--text)] flex items-center justify-center">
                <Lock size={16} strokeWidth={2} aria-hidden="true" />
              </div>
              <span className="font-display text-[21px] font-bold tracking-tight text-[var(--background)]">
                TraceX
              </span>
            </div>

            <h2 className="font-display text-[26px] sm:text-[28px] font-bold leading-[1.15] mt-8 text-[var(--background)]">
              Graph-first blockchain forensic intelligence.
            </h2>
            <p className="mt-3 text-[13px] leading-relaxed text-[color-mix(in_srgb,var(--background)_72%,transparent)]">
              Trace attributed fund flows hop-by-hop across wallets, isolate bridge boundaries, and inspect verifiable evidence bundles in 2D or 3D plane projection.
            </p>
          </div>

          <div className="space-y-3">
            <div className="rounded-[14px] bg-[var(--primary)] text-[var(--text)] p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider opacity-80">
                  Spatial topology
                </div>
                <div className="font-display text-[17px] font-bold mt-0.5">
                  2D & 3D Plane Views
                </div>
              </div>
              <span className="w-8 h-8 rounded-full bg-[var(--text)] text-[var(--background)] flex items-center justify-center shrink-0">
                <ArrowUpRight size={15} aria-hidden="true" />
              </span>
            </div>

            <div className="rounded-[14px] bg-[var(--accent)] text-[var(--text)] p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider opacity-80">
                  Case evidence
                </div>
                <div className="font-display text-[17px] font-bold mt-0.5">
                  Auditable Attribution
                </div>
              </div>
              <span className="w-8 h-8 rounded-full bg-[var(--text)] text-[var(--background)] flex items-center justify-center shrink-0">
                <ArrowUpRight size={15} aria-hidden="true" />
              </span>
            </div>
          </div>
        </section>

        {/* Right Sign-In Form */}
        <section
          aria-labelledby="auth-heading"
          className="md:col-span-7 p-7 sm:p-10 flex flex-col justify-center bg-[var(--background)]"
        >
          <div className="max-w-[360px] w-full mx-auto">
            <span className="inline-block text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[var(--primary-deep)]">
              Analyst Access
            </span>
            <h1
              id="auth-heading"
              className="font-display text-[26px] font-bold text-[var(--text)] mt-1"
            >
              Sign in to TraceX
            </h1>
            <p className="text-[13px] text-[var(--text-muted)] mt-1.5 mb-6">
              Access active investigations, transaction trees, and verified forensic reports.
            </p>

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="login-username"
                  className="block text-[12.5px] font-semibold text-[var(--text)] mb-1.5"
                >
                  Username
                </label>
                <input
                  id="login-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="analyst"
                  className="w-full h-10 px-3.5 rounded-[10px] bg-[var(--surface-card)] border border-[var(--border-strong)] text-[13.5px] text-[var(--text)] placeholder-[var(--text-subtle)] focus:outline-none focus:border-[var(--primary)]"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-[12.5px] font-semibold text-[var(--text)] mb-1.5"
                >
                  Password
                </label>
                <input
                  id="login-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-10 px-3.5 rounded-[10px] bg-[var(--surface-card)] border border-[var(--border-strong)] text-[13.5px] text-[var(--text)] placeholder-[var(--text-subtle)] focus:outline-none focus:border-[var(--primary)]"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="text-[12.5px] text-[var(--text)] bg-[var(--surface-accent)] border border-[var(--accent-deep)] rounded-[10px] px-3.5 py-2.5"
                >
                  {error}
                </div>
              )}

              <div className="space-y-2.5 pt-1">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-10 rounded-[10px] bg-[var(--primary)] hover:brightness-95 disabled:opacity-60 text-[var(--text)] text-[13.5px] font-semibold transition-all cursor-pointer"
                >
                  {submitting ? 'Signing in…' : 'Sign In'}
                </button>

                <button
                  type="button"
                  onClick={handleOneClickLogin}
                  disabled={submitting}
                  className="w-full h-10 rounded-[10px] bg-[var(--accent)] hover:brightness-95 disabled:opacity-60 text-[var(--text)] text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <LogIn size={15} strokeWidth={1.9} aria-hidden="true" />
                  <span>One-Click Login</span>
                </button>
              </div>
            </form>

            {isLocalSandbox && (
              <div className="mt-6 pt-4 border-t border-[var(--border-subtle)] text-[12px] text-[var(--text-muted)] font-numeric">
                Sandbox accounts: admin / admin123 · analyst / analyst123
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
