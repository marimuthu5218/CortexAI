import React, { useState } from 'react';
import { ArrowRight, BookOpen, FileSearch, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { BrandMark } from '../components/AppShell';
import { api, type AuthResponse } from '../lib/api';

interface AuthViewProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAuthenticated: (auth: AuthResponse) => void;
}

export function AuthView({ theme, onToggleTheme, onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const auth =
        mode === 'login'
          ? await api.login(email.trim(), password)
          : await api.register(fullName.trim(), email.trim(), password);
      onAuthenticated(auth);
    } catch (err) {
      setError((err as Error).message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setDemoLoading(true);
    try {
      const auth = await api.demoLogin();
      onAuthenticated(auth);
    } catch (err) {
      setError((err as Error).message || 'Unable to launch demo workspace.');
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-cx-bg text-cx-text">
      <div className="grid min-h-screen lg:grid-cols-12">
        {/* Editorial Product Panel */}
        <div className="relative flex flex-col justify-between border-b border-cx-border bg-cx-surface px-6 py-8 lg:col-span-7 lg:border-r lg:border-b-0 lg:px-14 lg:py-12">
          <div className="flex items-center justify-between">
            <BrandMark />
            <button
              type="button"
              onClick={onToggleTheme}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-cx-border bg-cx-card text-cx-text-secondary transition-colors hover:bg-cx-elevated hover:text-cx-text"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>

          <div className="my-12 max-w-xl">
            <p className="font-mono text-xs font-medium tracking-wider text-cx-primary uppercase">
              Document Intelligence & Explainable Resume Analysis
            </p>
            <h1 className="cx-headline mt-3 text-3xl font-bold tracking-tight text-cx-text sm:text-5xl">
              Answers grounded in your documents. Scores you can explain.
            </h1>
            <p className="mt-5 text-base leading-relaxed text-cx-text-secondary">
              CortexAI turns technical specifications, policies, and resumes into structured workspace intelligence—with verifiable page citations, strict tenant isolation, and transparent 5-factor resume matching.
            </p>

            <div className="mt-8 grid gap-5 border-t border-cx-border pt-8 sm:grid-cols-3">
              <div>
                <BookOpen className="h-5 w-5 text-cx-primary" />
                <h2 className="mt-2.5 text-sm font-semibold text-cx-text">Cited RAG Search</h2>
                <p className="mt-1 text-xs leading-relaxed text-cx-muted">
                  Hybrid retrieval with page-level inline citations and prompt-injection delimiters.
                </p>
              </div>
              <div>
                <FileSearch className="h-5 w-5 text-cx-accent" />
                <h2 className="mt-2.5 text-sm font-semibold text-cx-text">Deterministic Scoring</h2>
                <p className="mt-1 text-xs leading-relaxed text-cx-muted">
                  Configurable 5-factor rubric with exact formulas, keyword gaps, and PDF export.
                </p>
              </div>
              <div>
                <ShieldCheck className="h-5 w-5 text-cx-info" />
                <h2 className="mt-2.5 text-sm font-semibold text-cx-text">Workspace RBAC</h2>
                <p className="mt-1 text-xs leading-relaxed text-cx-muted">
                  Role-scoped tenants, rotating refresh cookies, and structured audit logs.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-cx-muted">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5" />
              Server-side API key isolation
            </span>
            <span>·</span>
            <span>PDF, DOCX, TXT & Markdown</span>
            <span>·</span>
            <span>Dark & Light themes</span>
          </div>
        </div>

        {/* Auth Form Panel */}
        <div className="flex items-center justify-center px-6 py-12 lg:col-span-5 lg:px-12">
          <div className="w-full max-w-sm">
            <h2 className="text-2xl font-bold tracking-tight text-cx-text">
              {mode === 'login' ? 'Sign in to CortexAI' : 'Create your workspace'}
            </h2>
            <p className="mt-1.5 text-sm text-cx-text-secondary">
              {mode === 'login'
                ? 'Continue to your team documents and resume reports.'
                : 'Start organizing documents and analyzing candidates in seconds.'}
            </p>

            <button
              type="button"
              onClick={handleDemo}
              disabled={demoLoading || loading}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-cx-primary px-4 py-2.5 text-sm font-semibold text-cx-primary-contrast transition-colors hover:bg-cx-primary-hover disabled:opacity-60"
            >
              {demoLoading ? 'Opening demo workspace...' : 'Explore Demo Workspace'}
              {!demoLoading && <ArrowRight className="h-4 w-4" />}
            </button>

            <div className="my-6 flex items-center gap-3">
              <div className="h-px flex-1 bg-cx-border" />
              <span className="text-xs text-cx-muted">or use email</span>
              <div className="h-px flex-1 bg-cx-border" />
            </div>

            <div className="mb-5 grid grid-cols-2 rounded-lg border border-cx-border bg-cx-surface p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                  mode === 'login'
                    ? 'bg-cx-card text-cx-text shadow-sm'
                    : 'text-cx-muted hover:text-cx-text'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                  mode === 'register'
                    ? 'bg-cx-card text-cx-text shadow-sm'
                    : 'text-cx-muted hover:text-cx-text'
                }`}
              >
                Register
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label htmlFor="auth-name" className="mb-1.5 block text-xs font-medium text-cx-text-secondary">
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Jordan Patel"
                    className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text placeholder:text-cx-muted focus:border-cx-primary focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="mb-1.5 block text-xs font-medium text-cx-text-secondary">
                  Work email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="alex@cortexai.dev"
                  className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text placeholder:text-cx-muted focus:border-cx-primary focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="mb-1.5 block text-xs font-medium text-cx-text-secondary">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'At least 8 characters' : 'Enter password'}
                  className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text placeholder:text-cx-muted focus:border-cx-primary focus:outline-none"
                />
              </div>

              {error && (
                <div className="rounded-lg border border-cx-danger/30 bg-cx-danger-soft px-3 py-2 text-xs text-cx-danger">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading || demoLoading}
                className="w-full rounded-lg border border-cx-border-strong bg-cx-card px-4 py-2.5 text-sm font-semibold text-cx-text transition-colors hover:bg-cx-elevated disabled:opacity-60"
              >
                {loading
                  ? mode === 'login'
                    ? 'Signing in...'
                    : 'Creating account...'
                  : mode === 'login'
                    ? 'Sign in'
                    : 'Create account'}
              </button>
            </form>

            <p className="mt-6 text-center text-xs text-cx-muted">
              Demo credentials: <span className="font-mono text-cx-text-secondary">alex@cortexai.dev</span> /{' '}
              <span className="font-mono text-cx-text-secondary">Password123</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
