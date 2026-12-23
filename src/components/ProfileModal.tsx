import { useState } from 'react';
import { Lock, Phone, User, X } from 'lucide-react';
import { useApp } from '../context/useApp';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import { tiffinRepository } from '../repositories/tiffinRepository';
import { setUserPinInNeon } from '../services/syncService';

export function ProfileModal({ onClose }: { onClose: () => void }) {
  const { currentUser, settings, neonHealth, cloudSession, t } = useApp();
  const isAdmin = currentUser.role === 'admin';

  useModalBackHandler(true, onClose);

  const [name, setName] = useState(currentUser.name);
  const [phone, setPhone] = useState(currentUser.phone || '');
  const [businessName, setBusinessName] = useState(settings.businessName);
  const [upiId, setUpiId] = useState(settings.upiId);
  const [newPin, setNewPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError('');
    setSaving(true);
    try {
      await tiffinRepository.updateProfile(currentUser.id, {
        name,
        phone,
        ...(isAdmin ? { businessName, upiId } : {}),
      });

      if (newPin.trim()) {
        if (newPin.trim().length < 4) {
          throw new Error('PIN must be at least 4 digits.');
        }
        if (neonHealth.databaseConnected && cloudSession) {
          await setUserPinInNeon(newPin.trim());
        } else {
          const pins = JSON.parse(
            localStorage.getItem('tiffin_local_pins_v1') || '{}'
          ) as Record<string, string>;
          pins[currentUser.id] = newPin.trim();
          localStorage.setItem('tiffin_local_pins_v1', JSON.stringify(pins));
        }
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="glass-modal rounded-[26px] max-w-md w-full p-5 space-y-3.5"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-[#0F1B2D] text-base">Edit Profile</h3>
            <p className="text-[11px] text-[#4B607D]">
              Role:{' '}
              {currentUser.role === 'admin'
                ? t.adminRole
                : currentUser.role === 'customer'
                  ? t.customerRole
                  : t.memberRole}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full glass-btn-light flex items-center justify-center text-[#0F1B2D]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-[#4B607D] mb-1">Name</label>
            <div className="relative">
              <User className="w-4 h-4 text-[#6B809E] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-2xl glass-input pl-10 pr-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#4B607D] mb-1">
              {t.rooms.phone}
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-[#6B809E] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Mobile number"
                className="w-full rounded-2xl glass-input pl-10 pr-3 py-2 text-sm"
              />
            </div>
          </div>

          {isAdmin && (
            <>
              <div>
                <label className="block text-[11px] font-semibold text-[#4B607D] mb-1">
                  {t.setup.businessName}
                </label>
                <input
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  className="w-full rounded-2xl glass-input px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4B607D] mb-1">
                  {t.setup.upiId}
                </label>
                <input
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="yourname@upi"
                  className="w-full rounded-2xl glass-input px-3 py-2 text-sm"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-[#4B607D] mb-1">
              New PIN (optional)
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#6B809E] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                inputMode="numeric"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="Leave blank to keep current PIN"
                className="w-full rounded-2xl glass-input pl-10 pr-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        {error && <p className="text-xs text-rose-600 font-semibold">{error}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full glass-btn-light text-xs font-semibold text-[#0F1B2D]"
          >
            {t.common.cancel}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-full glass-btn-sage text-xs font-semibold disabled:opacity-50"
          >
            {saving ? 'Saving...' : t.common.save}
          </button>
        </div>
      </form>
    </div>
  );
}
