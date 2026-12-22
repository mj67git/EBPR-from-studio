import React, { useState } from 'react';
import { KeyRound, Loader2, LogIn } from 'lucide-react';
import { ApiError } from '../api/client';
import { useAuth } from './AuthContext';
import { ErrorNotice } from '../components/ui/ErrorNotice';

const inputClass = 'field h-10';

const LOGO = '/brand/temad-logo.png';
/** Backdrop of the sign-in screens (slate-100) */
const AUTH_BG = '#f5f7fa';

function AuthCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <main className="min-h-[100dvh] flex items-center justify-center p-4" style={{ backgroundColor: AUTH_BG }} dir="rtl">
      <div className="w-full max-w-sm space-y-4">
        <div className="flex flex-col items-center text-center gap-2">
          {/* The company logo as it is printed on the records: still, full contrast */}
          <img src={LOGO} alt="تماد" className="h-20 w-auto" />
          <h1 className="page-title">{title}</h1>
          <p className="text-sm text-slate-600">{subtitle}</p>
        </div>
        <div className="card p-6 shadow-sm">{children}</div>
        <p className="text-center text-xs text-slate-600">شرکت تولید مواد اولیه داروپخش (تماد)</p>
      </div>
    </main>
  );
}

export function LoginScreen() {
  const { login, notice } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'خطا در ورود.');
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title="سامانه صدور و چاپ بچ‌رکورد تماد" subtitle="ورود کاربران مجاز">
      <form onSubmit={submit} className="space-y-3 text-sm">
        {notice && <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">{notice}</div>}
        <label className="block">
          <span className="label mb-1.5">نام کاربری</span>
          <input
            autoFocus
            autoComplete="username"
            dir="ltr"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className="label mb-1.5">رمز عبور</span>
          <input
            type="password"
            autoComplete="current-password"
            dir="ltr"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
        </label>
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <button
          type="submit"
          disabled={busy || !username || !password}
          className="btn btn-primary w-full h-10"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
          ورود
        </button>
      </form>
    </AuthCard>
  );
}

export function ChangePasswordScreen({ onDone }: { onDone?: () => void }) {
  const { user, changePassword, logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== repeat) {
      setError('رمز عبور جدید و تکرار آن یکسان نیست.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await changePassword(current, next);
      onDone?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'خطا در تغییر رمز عبور.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title={user?.mustChangePassword ? 'تغییر رمز عبور موقت' : 'تغییر رمز عبور'}
      subtitle={`${user?.fullName ?? ''} — حداقل ۸ کاراکتر شامل حروف و عدد`}
    >
      <form onSubmit={submit} className="space-y-3 text-sm">
        {(
          [
            ['رمز عبور فعلی', current, setCurrent, 'current-password'],
            ['رمز عبور جدید', next, setNext, 'new-password'],
            ['تکرار رمز عبور جدید', repeat, setRepeat, 'new-password'],
          ] as const
        ).map(([label, value, setter, autoComplete]) => (
          <label key={label} className="block">
            <span className="label mb-1.5">{label}</span>
            <input
              type="password"
              dir="ltr"
              autoComplete={autoComplete}
              value={value}
              onChange={(e) => setter(e.target.value)}
              className={inputClass}
            />
          </label>
        ))}
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <button
          type="submit"
          disabled={busy || !current || !next || !repeat}
          className="btn btn-primary w-full h-10"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
          ثبت رمز عبور جدید
        </button>
        <button
          type="button"
          onClick={() => (onDone && !user?.mustChangePassword ? onDone() : logout())}
          className="w-full px-4 py-2 font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
        >
          {onDone && !user?.mustChangePassword ? 'انصراف' : 'خروج'}
        </button>
      </form>
    </AuthCard>
  );
}

/** Shows login / forced password change until the user may use the application */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const { status, user } = useAuth();
  if (status === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-600 text-sm" dir="rtl">
        <Loader2 className="w-5 h-5 animate-spin ml-2" /> در حال بارگذاری…
      </div>
    );
  }
  if (status === 'anonymous' || !user) return <LoginScreen />;
  if (user.mustChangePassword) return <ChangePasswordScreen />;
  return <>{children}</>;
}
