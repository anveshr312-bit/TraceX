import { useState, type FormEvent } from 'react';
import { Lock, LogIn } from 'lucide-react';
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
    <main className="min-h-screen w-full bg-[#151A24] flex items-center justify-center p-6">
      <section
        aria-labelledby="auth-heading"
        className="w-full max-w-[380px] bg-[#202735] border border-[#303949] rounded-[6px] p-6"
      >
        <div className="flex items-center gap-2.5 mb-1">
          <div className="w-7 h-7 rounded-[4px] bg-[#242D3B] border border-[#303949] flex items-center justify-center text-[#009DFF]">
            <Lock size={15} strokeWidth={1.6} aria-hidden="true" />
          </div>
          <h1 id="auth-heading" className="text-[16px] font-semibold text-[#E1E6EF] tracking-tight">
            TraceX
          </h1>
        </div>
        <p className="text-[12px] text-[#929DAF] mb-5">
          Sign in to access blockchain forensic investigations and evidence bundles.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="login-username"
              className="block text-[12px] font-medium text-[#E1E6EF] mb-1.5"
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
              className="w-full h-9 px-3 rounded-[4px] bg-[#151A24] border border-[#303949] text-[13px] text-[#E1E6EF] placeholder-[#8995A7] focus:outline-none focus:border-[#009DFF]"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-[12px] font-medium text-[#E1E6EF] mb-1.5"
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
              className="w-full h-9 px-3 rounded-[4px] bg-[#151A24] border border-[#303949] text-[13px] text-[#E1E6EF] placeholder-[#8995A7] focus:outline-none focus:border-[#009DFF]"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="text-[12px] text-[#D47777] bg-[#D47777]/10 border border-[#D47777]/30 rounded-[4px] px-3 py-2"
            >
              {error}
            </div>
          )}

          <div className="space-y-2.5 pt-0.5">
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-9 rounded-[4px] bg-[#009DFF] hover:bg-[#19a8ff] disabled:opacity-60 text-[#151A24] text-[13px] font-semibold transition-colors cursor-pointer"
            >
              {submitting ? 'Signing in…' : 'Sign In'}
            </button>

            <button
              type="button"
              onClick={handleOneClickLogin}
              disabled={submitting}
              className="w-full h-9 rounded-[4px] bg-[#242D3B] hover:bg-[#2E3849] border border-[#303949] disabled:opacity-60 text-[#E1E6EF] text-[13px] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <LogIn size={14} strokeWidth={1.6} aria-hidden="true" />
              One-Click Login
            </button>
          </div>
        </form>

        {isLocalSandbox && (
          <div className="mt-4 pt-3 border-t border-[#303949] text-[11px] text-[#8995A7] font-mono-tabular">
            Sandbox accounts: admin / admin123 · analyst / analyst123
          </div>
        )}
      </section>
    </main>
  );
}
