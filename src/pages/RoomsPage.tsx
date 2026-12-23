import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Phone, Plus, UserPlus, Users } from 'lucide-react';
import { useApp } from '../context/useApp';
import { db } from '../db/database';
import { tiffinRepository } from '../repositories/tiffinRepository';
import { formatCurrency } from '../utils/dateUtils';

export function RoomsPage() {
  const { currentUser, settings, t } = useApp();
  const isAdmin = currentUser.role === 'admin';
  const isMember = currentUser.role === 'member';

  const rooms = useLiveQuery(() => db.rooms.toArray(), []) ?? [];
  const members = useLiveQuery(() => db.members.toArray(), []) ?? [];

  const [showAddRoom, setShowAddRoom] = useState(false);
  const [roomNumber, setRoomNumber] = useState('');
  const [roomName, setRoomName] = useState('');
  const [primaryName, setPrimaryName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [billingMode, setBillingMode] = useState<'consumption' | 'subscription'>('consumption');
  const [mealPrefs, setMealPrefs] = useState('');
  const [extraMembersText, setExtraMembersText] = useState('');

  const [addingMemberRoomId, setAddingMemberRoomId] = useState<string | null>(null);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberPhone, setNewMemberPhone] = useState('');
  const [newMemberCanLogin, setNewMemberCanLogin] = useState(false);

  const visibleRooms = isAdmin
    ? rooms
    : rooms.filter((r) => r.id === currentUser.roomId);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomNumber.trim() || !primaryName.trim()) return;
    const initialMembers = extraMembersText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => ({ name }));

    await tiffinRepository.createRoom({
      roomNumber,
      name: roomName || `Room ${roomNumber}`,
      primaryCustomerName: primaryName,
      contactPhone,
      billingMode,
      mealPreferences: mealPrefs,
      initialMembers,
    });
    setRoomNumber('');
    setRoomName('');
    setPrimaryName('');
    setContactPhone('');
    setMealPrefs('');
    setExtraMembersText('');
    setShowAddRoom(false);
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addingMemberRoomId || !newMemberName.trim()) return;
    await tiffinRepository.addRoomMember({
      roomId: addingMemberRoomId,
      name: newMemberName,
      phone: newMemberPhone,
      canLogin: newMemberCanLogin,
    });
    setAddingMemberRoomId(null);
    setNewMemberName('');
    setNewMemberPhone('');
    setNewMemberCanLogin(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-[#191B18]">{t.rooms.title}</h2>
        {isAdmin && (
          <button
            onClick={() => setShowAddRoom(!showAddRoom)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#191B18] text-white text-xs font-semibold hover:bg-[#2E322D]"
          >
            <Plus className="w-4 h-4" />
            {t.rooms.addRoom}
          </button>
        )}
      </div>

      {isAdmin && showAddRoom && (
        <form
          onSubmit={handleCreateRoom}
          className="soft-card p-4 space-y-3"
        >
          <div className="grid sm:grid-cols-3 gap-3">
            <input
              required
              placeholder={t.rooms.roomNumber}
              value={roomNumber}
              onChange={(e) => setRoomNumber(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              placeholder={`${t.rooms.roomName} (e.g. Room 104)`}
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={billingMode}
              onChange={(e) =>
                setBillingMode(e.target.value as 'consumption' | 'subscription')
              }
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="consumption">{t.rooms.consumption}</option>
              <option value="subscription">{t.rooms.subscription}</option>
            </select>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              required
              placeholder={t.rooms.primaryCustomer}
              value={primaryName}
              onChange={(e) => setPrimaryName(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              placeholder={t.rooms.phone}
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              placeholder="Other members (comma separated, e.g. Rahul, Meet)"
              value={extraMembersText}
              onChange={(e) => setExtraMembersText(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              placeholder="Meal preferences (e.g. Jain, less spicy)"
              value={mealPrefs}
              onChange={(e) => setMealPrefs(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddRoom(false)}
              className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-full bg-[#3B5E3C] text-white text-xs font-semibold"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        {visibleRooms.map((room) => {
          const roomMembers = members.filter((m) => m.roomId === room.id);
          return (
            <div
              key={room.id}
              className="soft-card p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-slate-800 text-base">{room.name}</h3>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium">
                      {room.billingMode === 'subscription'
                        ? t.rooms.subscription
                        : t.rooms.consumption}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Primary: <strong>{room.primaryCustomerName}</strong>
                  </p>
                  {room.contactPhone && (
                    <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                      <Phone className="w-3 h-3" /> {room.contactPhone}
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-slate-500">{t.rooms.outstanding}</p>
                  <p
                    className={`text-base font-bold ${
                      room.outstandingBalance > 0 ? 'text-rose-600' : 'text-emerald-600'
                    }`}
                  >
                    {formatCurrency(room.outstandingBalance, settings.currencySymbol)}
                  </p>
                </div>
              </div>

              {room.mealPreferences && (
                <p className="text-xs text-[#3B5E3C] bg-[#F4F8F4] px-3 py-1.5 rounded-xl border border-[#DCE6DD]">
                  Preferences: {room.mealPreferences}
                </p>
              )}

              <div className="pt-2 border-t border-[#EEF4EF] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#5E6E60] flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" /> {t.rooms.members} ({roomMembers.length})
                  </span>
                  {!isMember && (
                    <button
                      onClick={() => setAddingMemberRoomId(room.id)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#3B5E3C] hover:underline"
                    >
                      <UserPlus className="w-3.5 h-3.5" /> {t.rooms.addMember}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {roomMembers.map((m) => (
                    <div
                      key={m.id}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs ${
                        m.isActive
                          ? 'bg-[#F4F8F4] border-[#DCE6DD] text-[#191B18]'
                          : 'bg-slate-100 border-slate-200 text-slate-400 line-through'
                      }`}
                    >
                      <span>{m.name}</span>
                      {m.isPrimary && (
                        <span className="text-[10px] px-1.5 rounded-full bg-[#3B5E3C] text-white font-semibold">
                          Primary
                        </span>
                      )}
                      {!isMember && !m.isPrimary && (
                        <button
                          onClick={() => tiffinRepository.toggleMemberActive(m.id, !m.isActive)}
                          className="text-[10px] text-slate-500 hover:text-orange-600 ml-1"
                        >
                          {m.isActive ? 'Disable' : 'Enable'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {addingMemberRoomId && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleAddMember}
            className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-3 shadow-xl"
          >
            <h4 className="font-bold text-slate-800">{t.rooms.addMember}</h4>
            <input
              required
              placeholder="Member name"
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              placeholder="Phone (optional)"
              value={newMemberPhone}
              onChange={(e) => setNewMemberPhone(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={newMemberCanLogin}
                onChange={(e) => setNewMemberCanLogin(e.target.checked)}
              />
              Create optional read-only member account
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAddingMemberRoomId(null)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full bg-[#191B18] text-white text-xs font-semibold"
              >
                {t.common.save}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
