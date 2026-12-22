import React, { useState } from 'react';
import { Loader2, PenLine } from 'lucide-react';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Dialog } from './ui/Dialog';
import { ErrorNotice } from './ui/ErrorNotice';
import { FieldHint, FieldLabel, FormContextStrip, FormFooter } from './ui/FormLayout';

interface SignatureDialogProps {
  /** What the signature means, shown to the signer and stored with the signature */
  meaning: string;
  onSign: (password: string) => Promise<unknown>;
  onClose: () => void;
}

/**
 * Electronic signature: the signer sees their name and the meaning of the signature and
 * re-enters their password (21 CFR 11.50 / 11.200).
 */
export const SignatureDialog: React.FC<SignatureDialogProps> = ({ meaning, onSign, onClose }) => {
  const { user } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSign(password);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'خطا در ثبت امضا.');
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="امضای الکترونیکی"
      icon={PenLine}
      onClose={onClose}
      bodyClassName="min-h-0 flex-1 flex flex-col"
    >
      <form onSubmit={submit} className="min-h-0 flex-1 flex flex-col text-sm">
        <FormContextStrip
          items={[
            {
              label: 'امضاکننده',
              value: (
                <>
                  {user?.fullName}
                  {user?.username && (
                    <span className="text-slate-500 font-normal font-mono-num" dir="ltr">
                      {' '}
                      ({user.username})
                    </span>
                  )}
                </>
              ),
            },
            {
              label: 'معنای امضا',
              value: <span className="text-brand-900">{meaning}</span>,
            },
          ]}
        />

        <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-4">
          <div className="space-y-1.5">
            <FieldLabel htmlFor="signature-password" required>
              رمز عبور
            </FieldLabel>
            <input
              id="signature-password"
              type="password"
              autoFocus
              dir="ltr"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="field"
            />
            <FieldHint>
              با وارد کردن رمز عبور، این امضا معادل امضای دست‌نویس شما ثبت و همراه با تاریخ و ساعت در سابقهٔ سند نگهداری می‌شود.
            </FieldHint>
          </div>
          {error && <ErrorNotice>{error}</ErrorNotice>}
        </div>

        <FormFooter missing={password ? [] : ['رمز عبور']}>
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button type="submit" disabled={busy || !password} className="btn btn-sign">
            {busy ? <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <PenLine className="w-4 h-4 btn-sign-icon" aria-hidden="true" />}
            امضا و ثبت
          </button>
        </FormFooter>
      </form>
    </Dialog>
  );
};
