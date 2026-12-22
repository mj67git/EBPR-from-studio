import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Circle, Eye, EyeOff, KeyRound, Loader2, LogIn, ShieldCheck } from 'lucide-react';
import { ApiError } from '../api/client';
import { useAuth } from './AuthContext';
import { ErrorNotice } from '../components/ui/ErrorNotice';

const inputClass = 'field h-10';

const LOGO = '/brand/temad-logo.png';
const HERO_IMAGE = '/brand/dashboard-hero.jpg';
const MIN_PASSWORD_LENGTH = 8;

function hasLetterAndDigit(value: string): boolean {
  return /[A-Za-z\u0600-\u06FF]/.test(value) && /\d/.test(value);
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  inputRef,
  invalid,
  describedBy,
  autoFocus,
  onCapsChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  invalid?: boolean;
  describedBy?: string;
  autoFocus?: boolean;
  onCapsChange?: (capsOn: boolean) => void;
}) {
  const [visible, setVisible] = useState(false);

  const handleKeyState = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (onCapsChange && typeof e.getModifierState === 'function') {
      onCapsChange(e.getModifierState('CapsLock'));
    }
  };

  return (
    <div className="block">
      <label htmlFor={id} className="label mb-1.5">
        {label}
      </label>
      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          type={visible ? 'text' : 'password'}
          dir="ltr"
          autoFocus={autoFocus}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyState}
          onKeyUp={handleKeyState}
          onBlur={() => onCapsChange?.(false)}
          className={`${inputClass} pe-10`}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'مخفی کردن رمز عبور' : 'نمایش رمز عبور'}
          aria-pressed={visible}
          className="absolute inset-y-0 end-0.5 my-auto h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        >
          {visible ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

function AuthCard({
  title,
  subtitle,
  children,
  showBrandPanel = false,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  showBrandPanel?: boolean;
}) {
  return (
    <main className="app-backdrop min-h-[100dvh] flex items-center justify-center p-4 lg:p-8" dir="rtl">
      <div
        className={`w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_12px_40px_-20px_rgb(15_23_42/0.18)] ${
          showBrandPanel ? 'max-w-sm lg:max-w-4xl lg:grid lg:grid-cols-2' : 'max-w-sm'
        }`}
      >
        <div className="p-6 sm:p-8 lg:p-10 flex flex-col justify-center">
          <div className="flex flex-col items-center text-center gap-2 mb-6">
            {/* The company logo as it is printed on the records: still, full contrast */}
            <img src={LOGO} alt="تماد" className="h-20 w-auto" />
            <h1 className="page-title">{title}</h1>
            <p className="text-sm text-slate-600">{subtitle}</p>
          </div>
          {children}
          <p className="mt-6 text-center text-xs text-slate-600">شرکت تولید مواد اولیه داروپخش (تماد)</p>
        </div>

        {showBrandPanel && (
          <div className="hidden lg:flex relative flex-col justify-between p-10 bg-brand-900 text-white overflow-hidden">
            <img
              src={HERO_IMAGE}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover opacity-20 mix-blend-luminosity pointer-events-none"
            />
            <div className="absolute inset-0 bg-brand-900/75 pointer-events-none" aria-hidden="true" />
            <div className="relative space-y-2">
              <div className="text-xs font-semibold tracking-wider text-brand-200" dir="ltr">
                TEMAD BPR
              </div>
              <p className="text-xl font-bold leading-snug">
                مدیریت کنترل‌شدهٔ صدور، پایش و چاپ بچ‌رکوردها
              </p>
              <p className="text-sm text-brand-100 leading-7">
                دسترسی صرفاً برای کاربران مجاز و تعریف‌شده توسط مدیر سامانه فعال است.
              </p>
            </div>
            <div className="relative flex items-start gap-2.5 rounded-xl border border-white/15 bg-brand-950/50 p-4 text-xs text-brand-100 leading-6">
              <ShieldCheck className="w-5 h-5 shrink-0 text-amber-300 mt-0.5" aria-hidden="true" />
              <span>
                کلیهٔ ورودها، تغییرات و امضاهای الکترونیکی با نام کاربری و زمان دقیق در سابقهٔ ممیزی سامانه ثبت می‌شوند.
              </span>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

export function LoginScreen() {
  const { login, notice } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [capsLock, setCapsLock] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const capsId = useId();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = username.trim();
    if (!trimmed || !password) return;
    setBusy(true);
    setError(null);
    try {
      await login(trimmed, password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'خطا در ورود.');
      // Only clear password on authentication failure, not on transient network/server errors
      if (err instanceof ApiError && err.status === 401) {
        setPassword('');
      }
      requestAnimationFrame(() => passwordRef.current?.focus());
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title="سامانه صدور و چاپ بچ‌رکورد تماد" subtitle="ورود کاربران مجاز" showBrandPanel>
      <form onSubmit={submit} className="space-y-3.5 text-sm">
        {notice && (
          <div role="status" className="px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
            {notice}
          </div>
        )}
        <div className="block">
          <label htmlFor="login-username" className="label mb-1.5">
            نام کاربری
          </label>
          <input
            id="login-username"
            autoFocus
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            dir="ltr"
            aria-invalid={!!error || undefined}
            aria-describedby={error ? errorId : undefined}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <PasswordField
            id="login-password"
            label="رمز عبور"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
            inputRef={passwordRef}
            invalid={!!error}
            describedBy={[error ? errorId : null, capsLock ? capsId : null].filter(Boolean).join(' ') || undefined}
            onCapsChange={setCapsLock}
          />
          {capsLock && (
            <p id={capsId} role="status" className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              کلید Caps Lock روشن است.
            </p>
          )}
        </div>
        {error && <ErrorNotice id={errorId}>{error}</ErrorNotice>}
        <button
          type="submit"
          disabled={busy || !username.trim() || !password}
          className="btn btn-primary w-full h-10"
        >
          {busy ? (
            <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          ) : (
            <LogIn className="w-4 h-4" aria-hidden="true" />
          )}
          {busy ? 'در حال ورود…' : 'ورود'}
        </button>
        <p className="text-center text-xs text-slate-600 pt-1">
          در صورت فراموشی رمز عبور یا قفل شدن حساب، با مدیر سامانه تماس بگیرید.
        </p>
      </form>
    </AuthCard>
  );
}

function RuleItem({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className={`flex items-center gap-1.5 text-xs ${ok ? 'text-emerald-800 font-medium' : 'text-slate-600'}`}>
      {ok ? (
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
      ) : (
        <Circle className="w-3.5 h-3.5 shrink-0 text-slate-500" aria-hidden="true" />
      )}
      <span>{label}</span>
    </li>
  );
}

export function ChangePasswordScreen({
  onDone,
  asDialog = false,
}: {
  onDone?: () => void;
  /** Render as an accessible modal overlay inside the app instead of a full-page <main> */
  asDialog?: boolean;
}) {
  const { user, changePassword, logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [capsLock, setCapsLock] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  const errorId = useId();
  const capsId = useId();
  const canCancel = !!onDone && !user?.mustChangePassword;

  // Close modal on Escape and restore focus to the trigger when dismissed
  useEffect(() => {
    if (!asDialog) return;
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && canCancel && !busy) {
        e.preventDefault();
        onDone?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      prevFocused?.focus?.();
    };
  }, [asDialog, canCancel, busy, onDone]);

  const usernameLower = user?.username?.toLowerCase() ?? '';
  const ruleLength = next.length >= MIN_PASSWORD_LENGTH;
  const ruleChars = hasLetterAndDigit(next);
  const ruleNoUsername = next.length > 0 && (!usernameLower || !next.toLowerCase().includes(usernameLower));
  const ruleMatch = next.length > 0 && repeat.length > 0 && next === repeat;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleLength) {
      setError(`رمز عبور باید حداقل ${MIN_PASSWORD_LENGTH} کاراکتر باشد.`);
      return;
    }
    if (!ruleChars) {
      setError('رمز عبور باید شامل حروف و عدد باشد.');
      return;
    }
    if (!ruleNoUsername) {
      setError('رمز عبور نباید شامل نام کاربری باشد.');
      return;
    }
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

  const title = user?.mustChangePassword ? 'تغییر رمز عبور موقت' : 'تغییر رمز عبور';
  const subtitle = user?.fullName ? `${user.fullName} — انتخاب رمز عبور امن` : 'انتخاب رمز عبور امن';

  const formContent = (
    <form onSubmit={submit} className="space-y-3.5 text-sm">
      <PasswordField
        id="cp-current"
        label="رمز عبور فعلی"
        value={current}
        onChange={setCurrent}
        autoComplete="current-password"
        autoFocus
        invalid={!!error}
        describedBy={[error ? errorId : null, capsLock ? capsId : null].filter(Boolean).join(' ') || undefined}
        onCapsChange={setCapsLock}
      />
      <PasswordField
        id="cp-next"
        label="رمز عبور جدید"
        value={next}
        onChange={setNext}
        autoComplete="new-password"
        invalid={!!error && (!ruleLength || !ruleChars || !ruleNoUsername)}
        describedBy={[error ? errorId : null, capsLock ? capsId : null].filter(Boolean).join(' ') || undefined}
        onCapsChange={setCapsLock}
      />
      <PasswordField
        id="cp-repeat"
        label="تکرار رمز عبور جدید"
        value={repeat}
        onChange={setRepeat}
        autoComplete="new-password"
        invalid={!!error && next !== repeat}
        describedBy={[error ? errorId : null, capsLock ? capsId : null].filter(Boolean).join(' ') || undefined}
        onCapsChange={setCapsLock}
      />

      {capsLock && (
        <p id={capsId} role="status" className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          کلید Caps Lock روشن است.
        </p>
      )}

      <ul className="space-y-1 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5" aria-label="شرایط رمز عبور جدید">
        <RuleItem ok={ruleLength} label="حداقل ۸ کاراکتر" />
        <RuleItem ok={ruleChars} label="شامل حروف و عدد" />
        <RuleItem ok={ruleNoUsername} label="بدون شامل بودن نام کاربری" />
        <RuleItem ok={ruleMatch} label="تطابق رمز جدید و تکرار آن" />
      </ul>

      {error && <ErrorNotice id={errorId}>{error}</ErrorNotice>}
      <button
        type="submit"
        disabled={busy || !current || !next || !repeat}
        className="btn btn-primary w-full h-10"
      >
        {busy ? (
          <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        ) : (
          <KeyRound className="w-4 h-4" aria-hidden="true" />
        )}
        {busy ? 'در حال ثبت…' : 'ثبت رمز عبور جدید'}
      </button>
      <button
        type="button"
        onClick={() => (canCancel ? onDone?.() : void logout())}
        disabled={busy}
        className="btn btn-ghost w-full h-10"
      >
        {canCancel ? 'انصراف' : 'خروج'}
      </button>
    </form>
  );

  if (asDialog) {
    return (
      <div
        className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45"
        dir="rtl"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && canCancel && !busy) onDone?.();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
        >
          <div className="text-center space-y-1 mb-5">
            <h2 id={titleId} className="text-lg font-bold text-slate-900">
              {title}
            </h2>
            <p className="text-sm text-slate-600">{subtitle}</p>
          </div>
          {formContent}
        </div>
      </div>
    );
  }

  return (
    <AuthCard title={title} subtitle={subtitle}>
      {formContent}
    </AuthCard>
  );
}

/** Shows login / forced password change until the user may use the application */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const { status, user, initError, retryInit } = useAuth();
  if (initError) {
    return (
      <AuthCard title="سامانه صدور و چاپ بچ‌رکورد تماد" subtitle="خطا در ارتباط با سرور">
        <ErrorNotice onRetry={retryInit}>{initError}</ErrorNotice>
      </AuthCard>
    );
  }
  if (status === 'loading') {
    return (
      <div role="status" className="app-backdrop min-h-[100dvh] flex items-center justify-center text-slate-600 text-sm" dir="rtl">
        <Loader2 className="w-5 h-5 animate-spin motion-reduce:animate-none me-2" aria-hidden="true" />
        در حال بارگذاری…
      </div>
    );
  }
  if (status === 'anonymous' || !user) return <LoginScreen />;
  if (user.mustChangePassword) return <ChangePasswordScreen />;
  return <>{children}</>;
}
