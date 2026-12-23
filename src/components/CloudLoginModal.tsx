import { useState } from 'react';
import { Database, Lock, X } from 'lucide-react';
import { useApp } from '../context/useApp';

export function CloudLoginModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { signInNeon } = useApp();
  const [identifier, setIdentifier] = useState('admin');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await signInNeon(identifier, pin);
      setPin('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#191B18]/50 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-[26px] max-w-sm w-full p-5 space-y-4 shadow-2xl border border-[#DCE6DD]"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-full bg-[#EEF4EF] text-[#3B5E3C] flex items-center justify-center">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-[#191B18]">Connect to Neon Cloud</h3>
              <p className="text-[11px] text-[#5E6E60]">Sync rooms, meals & bills across phones</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#EEF4EF] flex items-center justify-center text-[#191B18]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-[#5E6E60] mb-1">
              Name, Phone, or &quot;admin&quot;
            </label>
            <input
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="admin or phone number"
              className="w-full rounded-2xl border border-[#DCE6DD] px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5E6E60] mb-1">PIN</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#7D8C7F] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                required
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Default initial PIN: 1234"
                className="w-full rounded-2xl border border-[#DCE6DD] pl-9 pr-3.5 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        <p className="text-[11px] text-[#5E6E60] bg-[#F4F8F4] p-2.5 rounded-xl border border-[#DCE6DD]">
          First time? Sign in with <strong>admin</strong> and PIN <strong>1234</strong>, then change your PIN in Setup.
        </p>

        {error && <p className="text-xs text-rose-600 font-semibold">{error}</p>}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-2.5 rounded-full bg-[#191B18] text-white text-sm font-semibold hover:bg-[#2E322D] disabled:opacity-50"
        >
          {loading ? 'Connecting...' : 'Sign In & Sync'}
        </button>
      </form>
    </div>
  );
}
