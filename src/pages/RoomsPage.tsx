import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Building2, Edit3, Plus, UserPlus, Users, X } from 'lucide-react';
import { useApp } from '../context/useApp';
import { db } from '../db/database';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import { tiffinRepository } from '../repositories/tiffinRepository';
import type { Room, RoomMember } from '../types/domain';
import { formatCurrency } from '../utils/dateUtils';

export function RoomsPage({
  initialOpenAddRoom,
  onClearInitialOpenAddRoom,
}: {
  initialOpenAddRoom?: boolean;
  onClearInitialOpenAddRoom?: () => void;
}) {
  const { currentUser, settings, t } = useApp();
  const isAdmin = currentUser.role === 'admin';
  const isMember = currentUser.role === 'member';

  const rooms = useLiveQuery(() => db.rooms.toArray(), []) ?? [];
  const members = useLiveQuery(() => db.members.toArray(), []) ?? [];

  const [showAddRoom, setShowAddRoom] = useState(Boolean(initialOpenAddRoom));
  const [roomNumber, setRoomNumber] = useState('');
  const [roomName, setRoomName] = useState('');
  const [primaryName, setPrimaryName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [extraMembersText, setExtraMembersText] = useState('');

  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  const [editRoomNumber, setEditRoomNumber] = useState('');
  const [editRoomName, setEditRoomName] = useState('');
  const [editPrimaryName, setEditPrimaryName] = useState('');
  const [editContactPhone, setEditContactPhone] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);

  const [addingMemberRoomId, setAddingMemberRoomId] = useState<string | null>(null);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberPhone, setNewMemberPhone] = useState('');
  const [newMemberCanLogin, setNewMemberCanLogin] = useState(false);

  const [editingMember, setEditingMember] = useState<RoomMember | null>(null);
  const [editMemberName, setEditMemberName] = useState('');
  const [editMemberPhone, setEditMemberPhone] = useState('');
  const [editMemberCanLogin, setEditMemberCanLogin] = useState(false);
  const [editMemberActive, setEditMemberActive] = useState(true);

  useEffect(() => {
    if (initialOpenAddRoom) {
      onClearInitialOpenAddRoom?.();
    }
  }, [initialOpenAddRoom, onClearInitialOpenAddRoom]);

  useModalBackHandler(Boolean(addingMemberRoomId), () => setAddingMemberRoomId(null));
  useModalBackHandler(Boolean(editingRoom), () => setEditingRoom(null));
  useModalBackHandler(Boolean(editingMember), () => setEditingMember(null));

  const visibleRooms = isAdmin
    ? rooms
    : rooms.filter((r) => r.id === currentUser.roomId);

  const openEditModal = (room: Room) => {
    setEditingRoom(room);
    setEditRoomNumber(room.roomNumber);
    setEditRoomName(room.name);
    setEditPrimaryName(room.primaryCustomerName);
    setEditContactPhone(room.contactPhone);
    setEditIsActive(room.isActive);
  };

  const openEditMemberModal = (member: RoomMember) => {
    setEditingMember(member);
    setEditMemberName(member.name);
    setEditMemberPhone(member.phone ?? '');
    setEditMemberCanLogin(member.canLogin);
    setEditMemberActive(member.isActive);
  };

  const handleSaveRoomEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRoom || !editRoomNumber.trim() || !editPrimaryName.trim()) return;
    await tiffinRepository.updateRoom(editingRoom.id, {
      roomNumber: editRoomNumber.trim(),
      name: editRoomName.trim() || `Room ${editRoomNumber.trim()}`,
      primaryCustomerName: editPrimaryName.trim(),
      contactPhone: editContactPhone.trim(),
      isActive: editIsActive,
    });
    setEditingRoom(null);
  };

  const handleSaveMemberEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember || !editMemberName.trim()) return;
    await tiffinRepository.updateRoomMember(editingMember.id, {
      name: editMemberName,
      phone: editMemberPhone,
      canLogin: editMemberCanLogin,
      isActive: editMemberActive,
    });
    setEditingMember(null);
  };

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
      billingMode: 'consumption',
      initialMembers,
    });
    setRoomNumber('');
    setRoomName('');
    setPrimaryName('');
    setContactPhone('');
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
        <h2 className="text-lg font-bold text-[#0F1B2D]">{t.rooms.title}</h2>
        {isAdmin && visibleRooms.length > 0 && (
          <button
            onClick={() => setShowAddRoom(!showAddRoom)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full glass-btn-dark text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            {t.rooms.addRoom}
          </button>
        )}
      </div>

      {isAdmin && visibleRooms.length === 0 && !showAddRoom && (
        <div className="min-h-[55vh] flex items-center justify-center">
          <div className="soft-card stagger-card p-7 max-w-sm w-full text-center space-y-4">
            <div className="w-14 h-14 rounded-full glass-subcard text-[#1E5BB8] flex items-center justify-center mx-auto">
              <Building2 className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#0F1B2D]">No Rooms Added Yet</h3>
              <p className="text-xs text-[#4B607D]">
                Create your first room and add members to start tracking daily tiffin meals and bills.
              </p>
            </div>
            <button
              onClick={() => setShowAddRoom(true)}
              className="inline-flex items-center justify-center gap-1.5 px-6 py-3 rounded-full glass-btn-dark text-sm font-semibold"
            >
              <Plus className="w-4 h-4" />
              {t.rooms.addRoom}
            </button>
          </div>
        </div>
      )}

      {isAdmin && showAddRoom && (
        <form
          onSubmit={handleCreateRoom}
          className="soft-card stagger-card p-4 space-y-3"
        >
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              required
              placeholder={t.rooms.roomNumber}
              value={roomNumber}
              onChange={(e) => setRoomNumber(e.target.value)}
              className="rounded-2xl glass-input px-3 py-2 text-sm"
            />
            <input
              placeholder={`${t.rooms.roomName} (e.g. Room 104)`}
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              className="rounded-2xl glass-input px-3 py-2 text-sm"
            />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              required
              placeholder={t.rooms.primaryCustomer}
              value={primaryName}
              onChange={(e) => setPrimaryName(e.target.value)}
              className="rounded-2xl glass-input px-3 py-2 text-sm"
            />
            <input
              placeholder={t.rooms.phone}
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              className="rounded-2xl glass-input px-3 py-2 text-sm"
            />
          </div>
          <input
            placeholder="Other members (comma separated, e.g. Rahul, Meet)"
            value={extraMembersText}
            onChange={(e) => setExtraMembersText(e.target.value)}
            className="w-full rounded-2xl glass-input px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddRoom(false)}
              className="px-4 py-1.5 rounded-full glass-btn-light text-xs font-semibold text-[#0F1B2D]"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              className="px-5 py-1.5 rounded-full glass-btn-sage text-xs font-semibold"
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
              className={`soft-card stagger-card p-4 space-y-3 ${
                room.isActive ? '' : 'opacity-65'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-bold text-[#0F1B2D] text-base">{room.name}</h3>
                    {!room.isActive && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-100/80 text-rose-700 font-semibold">
                        Inactive
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-start gap-2 shrink-0">
                  <div className="text-right">
                    <p className="text-[11px] text-[#4B607D]">{t.rooms.outstanding}</p>
                    <p
                      className={`text-base font-bold ${
                        room.outstandingBalance > 0 ? 'text-rose-600' : 'text-[#16468F]'
                      }`}
                    >
                      {formatCurrency(room.outstandingBalance, settings.currencySymbol)}
                    </p>
                  </div>
                  {isAdmin && (
                    <button
                      onClick={() => openEditModal(room)}
                      title="Edit Room"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full glass-btn-light text-xs font-semibold text-[#0F1B2D]"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-[#1E5BB8]" />
                      <span>Edit</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-white/60 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#4B607D] flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" /> {t.rooms.members} ({roomMembers.length})
                  </span>
                  {!isMember && (
                    <button
                      onClick={() => setAddingMemberRoomId(room.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full glass-btn-light text-xs font-semibold text-[#1E5BB8]"
                    >
                      <UserPlus className="w-3.5 h-3.5" /> {t.rooms.addMember}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {roomMembers.map((m) => (
                    <div
                      key={m.id}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs ${
                        m.isActive
                          ? 'glass-pill text-[#0F1B2D]'
                          : 'glass-subcard text-slate-400 line-through'
                      }`}
                    >
                      <span>{m.name}</span>
                      {m.isPrimary && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#1E5BB8]/85 text-white font-semibold">
                          Primary
                        </span>
                      )}
                      {!m.isPrimary && m.canLogin && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#1E5BB8]/15 text-[#16468F] font-semibold">
                          Login
                        </span>
                      )}
                      {!isMember && (
                        <button
                          onClick={() => openEditMemberModal(m)}
                          title={`Edit ${m.name}`}
                          aria-label={`Edit ${m.name}`}
                          className="p-0.5 rounded-full text-[#1E5BB8] hover:bg-white/70"
                        >
                          <Edit3 className="w-3 h-3" />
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

      {/* Edit Room Modal */}
      {editingRoom && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingRoom(null);
          }}
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveRoomEdit}
            className="glass-modal rounded-[26px] max-w-md w-full p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-[#0F1B2D]">Edit Room — {editingRoom.name}</h4>
              <button
                type="button"
                onClick={() => setEditingRoom(null)}
                className="w-8 h-8 rounded-full glass-btn-light flex items-center justify-center text-[#0F1B2D]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#4B607D] mb-1">
                  {t.rooms.roomNumber}
                </label>
                <input
                  required
                  value={editRoomNumber}
                  onChange={(e) => setEditRoomNumber(e.target.value)}
                  className="w-full rounded-2xl glass-input px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4B607D] mb-1">
                  {t.rooms.roomName}
                </label>
                <input
                  required
                  value={editRoomName}
                  onChange={(e) => setEditRoomName(e.target.value)}
                  className="w-full rounded-2xl glass-input px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#4B607D] mb-1">
                  {t.rooms.primaryCustomer}
                </label>
                <input
                  required
                  value={editPrimaryName}
                  onChange={(e) => setEditPrimaryName(e.target.value)}
                  className="w-full rounded-2xl glass-input px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4B607D] mb-1">
                  {t.rooms.phone}
                </label>
                <input
                  value={editContactPhone}
                  onChange={(e) => setEditContactPhone(e.target.value)}
                  className="w-full rounded-2xl glass-input px-3 py-2 text-sm"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-[#3B5170]">
              <input
                type="checkbox"
                checked={editIsActive}
                onChange={(e) => setEditIsActive(e.target.checked)}
              />
              Room is Active
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingRoom(null)}
                className="px-4 py-2 rounded-full glass-btn-light text-xs font-semibold text-[#0F1B2D]"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full glass-btn-sage text-xs font-semibold"
              >
                {t.common.save}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Member Modal */}
      {editingMember && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingMember(null);
          }}
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveMemberEdit}
            className="glass-modal rounded-[24px] max-w-sm w-full p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-[#0F1B2D]">Edit Member</h4>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="w-8 h-8 rounded-full glass-btn-light flex items-center justify-center text-[#0F1B2D]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#4B607D] mb-1">
                Member Name
              </label>
              <input
                required
                value={editMemberName}
                onChange={(e) => setEditMemberName(e.target.value)}
                className="w-full rounded-2xl glass-input px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#4B607D] mb-1">
                {t.rooms.phone}
              </label>
              <input
                value={editMemberPhone}
                onChange={(e) => setEditMemberPhone(e.target.value)}
                placeholder="Phone (optional)"
                className="w-full rounded-2xl glass-input px-3 py-2 text-sm"
              />
            </div>

            {!editingMember.isPrimary && (
              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2 text-xs text-[#3B5170]">
                  <input
                    type="checkbox"
                    checked={editMemberCanLogin}
                    onChange={(e) => setEditMemberCanLogin(e.target.checked)}
                  />
                  Allow Member Login (Default PIN: 1234)
                </label>
                <label className="flex items-center gap-2 text-xs text-[#3B5170]">
                  <input
                    type="checkbox"
                    checked={editMemberActive}
                    onChange={(e) => setEditMemberActive(e.target.checked)}
                  />
                  Member is Active
                </label>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="px-4 py-1.5 rounded-full glass-btn-light text-xs font-semibold text-[#0F1B2D]"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full glass-btn-sage text-xs font-semibold"
              >
                {t.common.save}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Member Modal */}
      {addingMemberRoomId && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setAddingMemberRoomId(null);
          }}
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleAddMember}
            className="glass-modal rounded-[24px] max-w-sm w-full p-5 space-y-3"
          >
            <h4 className="font-bold text-[#0F1B2D]">{t.rooms.addMember}</h4>
            <input
              required
              placeholder="Member name"
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
              className="w-full rounded-2xl glass-input px-3 py-2 text-sm"
            />
            <input
              placeholder="Phone (optional)"
              value={newMemberPhone}
              onChange={(e) => setNewMemberPhone(e.target.value)}
              className="w-full rounded-2xl glass-input px-3 py-2 text-sm"
            />
            <label className="flex items-center gap-2 text-xs text-[#3B5170]">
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
                className="px-4 py-1.5 rounded-full glass-btn-light text-xs font-semibold text-[#0F1B2D]"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full glass-btn-dark text-xs font-semibold"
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
