import { useState } from 'react';
import { Cloud, Languages, Lock, Phone, UtensilsCrossed, WifiOff } from 'lucide-react';
import { useApp } from '../context/useApp';
import { AmbientBackdrop } from './AmbientBackdrop';

export function LoginScreen() {
  const { signIn, lang, setLanguage, settings, cloudMode, isOnline } = useApp();
  const [identifier, setIdentifier] = useState('');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await signIn(identifier, pin);
      setPin('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen text-[#0F1B2D] flex flex-col justify-center px-4 py-8 relative">
      <AmbientBackdrop />
      <div className="max-w-md w-full mx-auto space-y-5">
        {/* Top Brand + Language Toggle */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-[#1E5BB8] text-white flex items-center justify-center shadow-sm">
              <UtensilsCrossed className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-base text-[#0F1B2D]">
                {settings.businessName || "Aunty's Home Tiffin"}
              </h1>
              <p className="text-[11px] text-[#4B607D]">
                {cloudMode ? 'Neon Postgres Cloud' : 'Local Ledger'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setLanguage(lang === 'en' ? 'gu' : 'en')}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full glass-pill text-xs font-semibold text-[#1E5BB8] hover:bg-white/80"
          >
            <Languages className="w-3.5 h-3.5" />
            <span>{lang === 'en' ? 'ગુજરાતી' : 'EN'}</span>
          </button>
        </div>

        {/* Login Card */}
        <form onSubmit={handleSubmit} className="soft-card p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-xl font-extrabold text-[#0F1B2D]">
              {lang === 'gu' ? 'એપમાં સાઇન ઇન કરો' : 'Sign In to Continue'}
            </h2>
            <p className="text-xs text-[#4B607D]">
              {lang === 'gu'
                ? 'આન્ટી (એડમિન), મુખ્ય ગ્રાહક અથવા રૂમના સભ્ય તરીકે લૉગિન કરો.'
                : 'Log in as Admin (Aunty), Primary Customer, or Room Member.'}
            </p>
          </div>

          {!isOnline && cloudMode && (
            <div className="flex items-center gap-2 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>Internet connection is required for first-time sign-in.</span>
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#4B607D] mb-1">
                {lang === 'gu' ? 'નામ, ફોન નંબર અથવા "admin"' : 'Name, Phone Number, or "admin"'}
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-[#6B809E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  required
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="admin or 9876543210"
                  className="w-full rounded-2xl glass-input pl-10 pr-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4B607D] mb-1">
                {lang === 'gu' ? 'PIN દાખલ કરો' : 'PIN'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#6B809E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  required
                  type="password"
                  inputMode="numeric"
                  autoComplete="current-password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="••••"
                  className="w-full rounded-2xl glass-input pl-10 pr-3.5 py-2.5 text-sm"
                />
              </div>
            </div>
          </div>

          {error && (
            <p className="text-xs text-rose-600 font-semibold bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-full glass-btn-dark text-sm font-semibold disabled:opacity-50"
          >
            {loading
              ? lang === 'gu'
                ? 'લૉગિન થઈ રહ્યું છે...'
                : 'Signing in...'
              : lang === 'gu'
                ? 'સાઇન ઇન કરો'
                : 'Sign In'}
          </button>

          <div className="p-3 rounded-2xl glass-subcard text-[11px] text-[#3B5170] space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-[#1E5BB8]">
              <Cloud className="w-3.5 h-3.5" />
              <span>{lang === 'gu' ? 'પ્રથમ વખત લૉગિન?' : 'First-time login help'}</span>
            </div>
            <p>
              {cloudMode ? (
                <>
                  Customers &amp; members sign in with their registered phone or name. The first PIN
                  is <strong>1234</strong>, and you will be asked to choose your own.
                </>
              ) : (
                <>
                  Admin login: <strong>admin</strong> • Default PIN: <strong>1234</strong> (you can
                  change it in <strong>Setup</strong> after signing in).
                </>
              )}
            </p>
          </div>
        </form>
      </div>
    </div>
  );
}
