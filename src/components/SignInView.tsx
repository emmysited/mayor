import { useState, type FormEvent } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { getSupabase } from '../lib/supabase';

interface SignInViewProps {
  onSignedIn: () => void;
  onError: (message: string) => void;
}

export function SignInView({ onSignedIn, onError }: SignInViewProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setFormError('Please enter your staff email and password.');
      return;
    }

    setSubmitting(true);
    setFormError('');

    try {
      const supabase = await getSupabase();
      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error) {
        const msg =
          error.message === 'Invalid login credentials'
            ? 'Incorrect email or password. Please check your credentials and try again.'
            : error.message;
        setFormError(msg);
        onError(msg);
        setSubmitting(false);
        return;
      }

      onSignedIn();
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      const msg =
        raw === 'Failed to fetch'
          ? 'Could not connect to the sign-in service. Please check your internet connection and try again.'
          : raw || 'Could not sign in. Please try again.';
      setFormError(msg);
      onError(msg);
      setSubmitting(false);
    }
  }

  return (
    <div
      className="min-h-[100dvh] grid place-items-center px-5 py-8 text-white"
      style={{
        background:
          'radial-gradient(1100px 500px at 70% -10%, rgba(27, 122, 90, 0.38), transparent), linear-gradient(160deg, #082c21 0%, #0f5a43 100%)',
      }}
    >
      <div className="w-full max-w-[400px]">
        <div className="text-center mb-6">
          <div className="w-16 h-16 rounded-full border-[3px] border-[#c9992f] bg-[#f6ecd2] text-[#0b3d2e] grid place-items-center font-display text-3xl font-bold mx-auto shadow-md">
            M
          </div>
          <h1 className="font-display text-3xl font-bold text-white mt-3 tracking-tight">
            CivicConnect
          </h1>
          <p className="text-sm text-white/80 mt-1">
            Mayor&apos;s Office Staff Dashboard
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-white text-[#14201b] rounded-2xl border border-[#e2e8e4] shadow-xl p-6"
          noValidate
        >
          <div className="flex items-center gap-2 mb-4">
            <Lock className="w-4 h-4 text-[#0b3d2e]" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold text-[#14201b]">
              Staff sign in
            </h2>
          </div>

          {formError && (
            <div
              role="alert"
              className="mb-4 rounded-xl bg-[#fef2f2] border border-[#fecaca] px-3.5 py-2.5 text-sm text-[#991b1b]"
            >
              {formError}
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label
                htmlFor="staff-email"
                className="block text-xs font-semibold text-[#5f6d66] mb-1.5"
              >
                Staff email
              </label>
              <input
                id="staff-email"
                type="email"
                autoComplete="username"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="office@city.go.ug"
                disabled={submitting}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-[#14201b] text-base focus:border-[#0b3d2e] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="staff-password"
                className="block text-xs font-semibold text-[#5f6d66] mb-1.5"
              >
                Password
              </label>
              <input
                id="staff-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                disabled={submitting}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-[#14201b] text-base focus:border-[#0b3d2e] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-xl bg-[#c9992f] hover:bg-[#b58724] text-[#241a02] font-bold text-base flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                  Signing in...
                </>
              ) : (
                'Sign in'
              )}
            </button>
          </div>

          <p className="text-xs text-[#5f6d66] mt-4 text-center">
            Authorized Mayor&apos;s Office staff only.
          </p>
        </form>
      </div>
    </div>
  );
}
