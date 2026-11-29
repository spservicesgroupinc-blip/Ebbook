import React, { useState, useEffect } from 'react';
import { User } from '../types';
import { CloudService, BACKEND_URL } from '../services/cloud';
import {
  Feather,
  Loader2,
  Lock,
  User as UserIcon,
  Link,
  Mail,
  PenLine,
  BookOpen,
  Cloud,
  Sparkles,
  Eye,
  EyeOff,
  CheckCircle2,
  BadgeCheck,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthScreenProps {
  onLogin: (user: User, options?: { isNewAccount?: boolean }) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onLogin }) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Initialize URL: Prioritize the constant from code, then localStorage, then empty
  const [backendUrl, setBackendUrl] = useState('');

  useEffect(() => {
    if (BACKEND_URL && BACKEND_URL.trim() !== '') {
      setBackendUrl(BACKEND_URL);
    } else {
      setBackendUrl(localStorage.getItem('lore_backend_url') || '');
    }
  }, []);

  // Shared credentials
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Create Account profile fields
  const [fullName, setFullName] = useState('');
  const [penName, setPenName] = useState('');
  const [email, setEmail] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const isLogin = mode === 'login';
  const previewAuthorByline = (penName.trim() || fullName.trim() || 'Your Author Name');

  const switchMode = (nextMode: 'login' | 'signup') => {
    setMode(nextMode);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!backendUrl) {
      setError('Please enter the Google Apps Script Web App URL.');
      return;
    }

    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      setError('Please enter your username.');
      return;
    }

    if (!isLogin) {
      const trimmedFullName = fullName.trim();
      const trimmedEmail = email.trim();
      if (!trimmedFullName) {
        setError('Please enter your full name so Lore can auto-fill your author credit.');
        return;
      }
      if (trimmedUsername.length < 3 || trimmedUsername.length > 40) {
        setError('Username must be between 3 and 40 characters.');
        return;
      }
      if (!/^[a-zA-Z0-9._-]+$/.test(trimmedUsername)) {
        setError('Username may only use letters, numbers, dots, hyphens, and underscores.');
        return;
      }
      if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        setError('Please enter a valid email address.');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setError(null);
    setIsLoading(true);

    try {
      if (!BACKEND_URL) {
        localStorage.setItem('lore_backend_url', backendUrl);
      }

      let user: User;
      if (isLogin) {
        user = await CloudService.login(backendUrl, trimmedUsername, password);
      } else {
        user = await CloudService.signup(backendUrl, trimmedUsername, password, {
          fullName: fullName.trim(),
          penName: penName.trim() || undefined,
          email: email.trim() || undefined,
        });
      }
      onLogin(user, { isNewAccount: !isLogin });
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setIsLoading(false);
    }
  };

  const inputBaseClass =
    'w-full h-11 pl-10 pr-4 bg-slate-50 border border-slate-200 rounded-lg text-sm leading-normal text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none transition-all';

  return (
    <div className="min-h-[100dvh] pt-safe pb-safe bg-slate-100/80 flex items-center justify-center p-4 sm:p-6">
      <div
        className={`w-full transition-all duration-300 ${
          isLogin ? 'max-w-md' : 'max-w-4xl'
        }`}
      >
        <div
          className={`bg-white rounded-2xl shadow-xl border border-slate-200/80 overflow-hidden ${
            isLogin ? '' : 'grid grid-cols-1 md:grid-cols-12'
          }`}
        >
          {/* Distinct Left Editorial Onboarding Panel — Shown Only in Create Account Mode */}
          {!isLogin && (
            <div className="md:col-span-5 bg-blue-950 text-white p-6 sm:p-8 flex flex-col justify-between relative overflow-hidden">
              <div className="relative z-10">
                <div className="flex items-center gap-3 mb-7">
                  <div className="w-11 h-11 bg-white/10 border border-white/15 rounded-xl flex items-center justify-center text-amber-300 shrink-0">
                    <Feather size={22} strokeWidth={2} />
                  </div>
                  <div>
                    <div className="font-serif text-xl font-bold tracking-tight leading-none">
                      Lore Studio
                    </div>
                    <div className="text-[11px] text-blue-200/80 uppercase tracking-widest mt-1">
                      Author Registration
                    </div>
                  </div>
                </div>

                <h2 className="font-serif text-2xl sm:text-[26px] font-bold leading-snug text-white mb-3">
                  Set up your author profile once.
                </h2>
                <p className="text-sm text-blue-200/90 leading-relaxed mb-7">
                  Your name flows automatically onto every book cover, title page,
                  children&apos;s storybook, and export—and you can override it anytime per book.
                </p>

                <div className="space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-amber-300 shrink-0 mt-0.5">
                      <BookOpen size={15} />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-white">
                        Auto-Filled Book Bylines
                      </div>
                      <p className="text-xs text-blue-200/80 leading-relaxed mt-0.5">
                        Covers, PDFs, DOCX manuscripts, and animated books populate with your name automatically.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-blue-200 shrink-0 mt-0.5">
                      <Cloud size={15} />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-white">
                        Private Google Drive Library
                      </div>
                      <p className="text-xs text-blue-200/80 leading-relaxed mt-0.5">
                        We create a dedicated folder in Drive to sync your books and illustrations across devices.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-emerald-300 shrink-0 mt-0.5">
                      <Sparkles size={15} />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-white">
                        Real Name or Pen Name
                      </div>
                      <p className="text-xs text-blue-200/80 leading-relaxed mt-0.5">
                        Add an optional pen name to publish under a pseudonym by default.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Live Author Byline Cover Preview */}
              <div className="relative z-10 mt-8 pt-5 border-t border-white/10">
                <div className="text-[10px] font-bold uppercase tracking-widest text-blue-300/80 mb-2">
                  Default Book Credit Preview
                </div>
                <div className="bg-white/10 border border-white/15 rounded-xl px-4 py-3">
                  <div className="text-[11px] text-blue-200/75 uppercase tracking-wider">
                    Title Page &amp; Cover Byline
                  </div>
                  <div className="font-serif text-base font-bold text-white mt-0.5 truncate">
                    By {previewAuthorByline}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Main Form Column */}
          <div className={isLogin ? 'p-6 sm:p-8' : 'md:col-span-7 p-6 sm:p-8'}>
            {/* Segmented Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/70 mb-6">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  isLogin
                    ? 'bg-white text-slate-900 shadow-sm border border-slate-200/60'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  !isLogin
                    ? 'bg-white text-blue-900 shadow-sm border border-slate-200/60'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Create Account
              </button>
            </div>

            {/* Mode-Specific Header */}
            {isLogin ? (
              <div className="text-center mb-7">
                <div className="w-14 h-14 bg-blue-900 rounded-xl flex items-center justify-center mx-auto mb-3.5 text-white shadow-lg shadow-blue-900/20">
                  <Feather size={28} strokeWidth={2} />
                </div>
                <h1 className="text-2xl sm:text-3xl font-serif font-bold text-slate-900">
                  Welcome Back
                </h1>
                <p className="text-slate-500 text-sm mt-1.5">
                  Sign in to access your Lore Cloud library
                </p>
              </div>
            ) : (
              <div className="mb-6">
                <h1 className="text-2xl font-serif font-bold text-slate-900">
                  Create Your Author Account
                </h1>
                <p className="text-slate-500 text-sm mt-1">
                  Enter your name and choose login credentials to start writing.
                </p>
              </div>
            )}

            {error && (
              <div className="mb-5 p-3.5 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg leading-snug">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Only show URL input if NOT hardcoded in source code */}
              {(!BACKEND_URL || BACKEND_URL === '') && (
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                    Backend URL
                  </label>
                  <div className="relative">
                    <Link
                      size={16}
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      type="url"
                      value={backendUrl}
                      onChange={(e) => setBackendUrl(e.target.value)}
                      placeholder="https://script.google.com/..."
                      className={inputBaseClass}
                      required
                    />
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Deploy the provided Google Apps Script and paste the Web App URL here.
                  </p>
                </div>
              )}

              {/* Author Profile Fields — Create Account Only */}
              {!isLogin && (
                <div className="space-y-3.5 pb-4 border-b border-slate-100">
                  <div className="text-[11px] font-bold text-blue-900 uppercase tracking-wider flex items-center gap-1.5">
                    <BadgeCheck size={14} className="text-blue-600" />
                    Author Identity
                  </div>

                  <div>
                    <label
                      htmlFor="signup-fullname"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Full Name <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <UserIcon
                        size={16}
                        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                      />
                      <input
                        id="signup-fullname"
                        type="text"
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g., Elena Vance"
                        className={inputBaseClass}
                        required
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Automatically fills the author name on every book you create.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label
                        htmlFor="signup-penname"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Pen Name <span className="text-slate-400 font-normal">(Optional)</span>
                      </label>
                      <div className="relative">
                        <PenLine
                          size={16}
                          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                        />
                        <input
                          id="signup-penname"
                          type="text"
                          value={penName}
                          onChange={(e) => setPenName(e.target.value)}
                          placeholder="e.g., E. M. Vance"
                          className={inputBaseClass}
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="signup-email"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Email <span className="text-slate-400 font-normal">(Optional)</span>
                      </label>
                      <div className="relative">
                        <Mail
                          size={16}
                          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                        />
                        <input
                          id="signup-email"
                          type="email"
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="elena@example.com"
                          className={inputBaseClass}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Account Credentials Section */}
              <div className="space-y-3.5">
                {!isLogin && (
                  <div className="text-[11px] font-bold text-blue-900 uppercase tracking-wider flex items-center gap-1.5">
                    <Lock size={13} className="text-blue-600" />
                    Login Credentials
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-username"
                    className={
                      isLogin
                        ? 'block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5'
                        : 'block text-xs font-semibold text-slate-700 mb-1.5'
                    }
                  >
                    Username {!isLogin && <span className="text-red-500">*</span>}
                  </label>
                  <div className="relative">
                    <UserIcon
                      size={16}
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      id="auth-username"
                      type="text"
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={isLogin ? 'Enter your username' : 'Choose a username (e.g., elenavance)'}
                      className={inputBaseClass}
                      required
                    />
                  </div>
                </div>

                <div className={isLogin ? 'space-y-3.5' : 'grid grid-cols-1 sm:grid-cols-2 gap-3.5'}>
                  <div>
                    <label
                      htmlFor="auth-password"
                      className={
                        isLogin
                          ? 'block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5'
                          : 'block text-xs font-semibold text-slate-700 mb-1.5'
                      }
                    >
                      Password {!isLogin && <span className="text-red-500">*</span>}
                    </label>
                    <div className="relative">
                      <Lock
                        size={16}
                        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                      />
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={isLogin ? 'current-password' : 'new-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={isLogin ? 'Enter your password' : 'Min. 6 characters'}
                        className={`${inputBaseClass} pr-10`}
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 transition-colors"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>

                  {!isLogin && (
                    <div>
                      <label
                        htmlFor="auth-confirm-password"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Confirm Password <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <CheckCircle2
                          size={16}
                          className={`pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 ${
                            confirmPassword && confirmPassword === password
                              ? 'text-emerald-500'
                              : 'text-slate-400'
                          }`}
                        />
                        <input
                          id="auth-confirm-password"
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className={`${inputBaseClass} pr-10`}
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((prev) => !prev)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 transition-colors"
                          aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                        >
                          {showConfirmPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className={`w-full font-bold py-3 px-4 rounded-xl transition-all flex items-center justify-center gap-2 mt-2 whitespace-nowrap disabled:opacity-60 ${
                  isLogin
                    ? 'bg-blue-900 hover:bg-blue-800 text-white shadow-lg shadow-blue-900/20'
                    : 'bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-600/25'
                }`}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="animate-spin" size={18} />
                    <span>{isLogin ? 'Signing In...' : 'Creating Author Account...'}</span>
                  </>
                ) : isLogin ? (
                  'Sign In'
                ) : (
                  'Create Author Account'
                )}
              </button>
            </form>

            <div className="mt-5 text-center">
              <button
                type="button"
                onClick={() => switchMode(isLogin ? 'signup' : 'login')}
                className="text-sm text-slate-500 hover:text-blue-700 font-medium py-1 transition-colors"
              >
                {isLogin
                  ? 'New to Lore? Create an author account'
                  : 'Already have an account? Sign in'}
              </button>
            </div>

            <div className="mt-4">
              <PWAInstallButton variant="light" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
