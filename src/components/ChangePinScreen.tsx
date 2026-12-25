import { useState } from 'react';
import { Lock } from 'lucide-react';
import { useApp } from '../context/useApp';
import { AmbientBackdrop } from './AmbientBackdrop';

/** Shown after signing in with the default PIN. Nothing else opens until a new PIN is saved. */
export function ChangePinScreen() {
  const { changePin, signOut, currentUser, lang } = useApp();
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const gu = lang === 'gu';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (pin !== confirmPin) {
      setError(gu ? 'બંને PIN સરખા નથી.' : 'The two PINs do not match.');
      return;
    }
    setSaving(true);
    try {
      await changePin(pin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update PIN');
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen text-[#0F1B2D] flex flex-col justify-center px-4 py-8 relative">
      <AmbientBackdrop />
      <form onSubmit={handleSubmit} className="soft-card p-6 space-y-4 max-w-md w-full mx-auto">
        <div className="space-y-1">
          <h2 className="text-xl font-extrabold flex items-center gap-2">
            <Lock className="w-5 h-5 text-[#1E5BB8]" />
            {gu ? 'નવો PIN પસંદ કરો' : 'Choose a new PIN'}
          </h2>
          <p className="text-xs text-[#4B607D]">
            {gu
              ? `${currentUser.name}, આગળ વધવા માટે 1234 સિવાયનો PIN સેટ કરો.`
              : `${currentUser.name}, set a PIN other than 1234 to continue.`}
          </p>
        </div>
        {[
          { label: gu ? 'નવો PIN' : 'New PIN', value: pin, set: setPin },
          { label: gu ? 'PIN ફરી લખો' : 'Repeat new PIN', value: confirmPin, set: setConfirmPin },
        ].map((field) => (
          <label key={field.label} className="block text-xs font-semibold text-[#4B607D]">
            {field.label}
            <input
              required
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              minLength={4}
              value={field.value}
              onChange={(e) => field.set(e.target.value)}
              className="mt-1 w-full rounded-2xl glass-input px-3.5 py-2.5 text-sm"
            />
          </label>
        ))}
        {error && <p className="text-xs text-rose-600 font-semibold">{error}</p>}
        <button
          type="submit"
          disabled={saving}
          className="w-full py-3 rounded-full glass-btn-dark text-sm font-semibold disabled:opacity-50"
        >
          {gu ? 'PIN સાચવો' : 'Save PIN'}
        </button>
        <button
          type="button"
          onClick={() => signOut()}
          className="w-full text-xs font-semibold text-[#4B607D]"
        >
          {gu ? 'સાઇન આઉટ' : 'Sign out'}
        </button>
      </form>
    </div>
  );
}
