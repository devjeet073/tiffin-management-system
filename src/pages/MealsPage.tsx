import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CalendarClock,
  Check,
  Edit3,
  History,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { useApp } from '../context/useApp';
import { db } from '../db/database';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import { mealLabel, unitLabel } from '../i18n/translations';
import { DuplicateMealError, tiffinRepository } from '../repositories/tiffinRepository';
import type {
  BillingUnit,
  MealEntry,
  MealEntryMode,
  MealType,
  MemberAllocation,
  RecurringSchedule,
  RoomMember,
} from '../types/domain';
import {
  formatCurrency,
  formatDisplayDate,
  getDefaultMealTypeForTime,
  todayIso,
} from '../utils/dateUtils';

const AUDIT_ACTION_LABELS: Record<string, string> = {
  created_and_approved: 'Created & Approved',
  submitted_for_approval: 'Submitted for Approval',
  meal_edited: 'Edited',
  approved: 'Approved',
  rejected: 'Rejected',
  cancellation_requested: 'Cancellation Requested',
  cancellation_approved: 'Cancellation Approved',
  cancellation_rejected: 'Cancellation Rejected',
  correction_requested: 'Correction Requested',
  correction_approved: 'Correction Approved',
  correction_rejected: 'Correction Rejected',
};

function formatAuditAction(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action.replace(/_/g, ' ');
}

export interface MealFocus {
  roomId: string;
  mealType: MealType;
  entryId?: string;
}

/** Someone who left stays on their old meals, or changing such a meal would drop their number */
const isOnMeal = (member: RoomMember, entry: MealEntry | null) =>
  member.isActive || Boolean(entry?.memberAllocations.some((a) => a.memberId === member.id));

export function MealsPage({
  initialComposerMealType,
  onClearInitialComposer,
  onRedirectToAddRoom,
  focus,
}: {
  initialComposerMealType?: MealType | null;
  onClearInitialComposer?: () => void;
  onRedirectToAddRoom?: () => void;
  /** Show only this room's meal, and open the entry when one is given */
  focus?: MealFocus | null;
}) {
  const { currentUser, settings, lang, t } = useApp();
  const isAdmin = currentUser.role === 'admin';
  const isMember = currentUser.role === 'member';

  const rooms = useLiveQuery(() => db.rooms.toArray(), []) ?? [];
  const members = useLiveQuery(() => db.members.toArray(), []) ?? [];
  const entries =
    useLiveQuery(() => db.mealEntries.orderBy('mealDate').reverse().toArray(), []) ?? [];
  const requests = useLiveQuery(() => db.mealRequests.toArray(), []) ?? [];

  const [pendingSchedules, setPendingSchedules] = useState<RecurringSchedule[]>([]);
  const today = todayIso();

  useEffect(() => {
    tiffinRepository
      .getPendingScheduleOccurrences(
        today,
        isAdmin ? undefined : currentUser.roomId
      )
      .then(setPendingSchedules);
  }, [today, isAdmin, currentUser.roomId, entries.length]);

  const activeRooms = rooms.filter((r) => r.isActive);
  const [composerOpen, setComposerOpen] = useState(Boolean(initialComposerMealType));
  const [editingEntry, setEditingEntry] = useState<MealEntry | null>(null);
  const composerRooms = editingEntry
    ? rooms.filter((r) => r.isActive || r.id === editingEntry.roomId)
    : activeRooms;
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [mealType, setMealType] = useState<MealType>(
    () => initialComposerMealType ?? getDefaultMealTypeForTime(settings.activeMealTypes)
  );
  const [mealDate, setMealDate] = useState<string>(todayIso());
  const [entryMode, setEntryMode] = useState<MealEntryMode>('quick');
  const [entryBillingUnit, setEntryBillingUnit] = useState<BillingUnit>(
    settings.billingUnit === 'tiffin' ? 'tiffin' : 'bhakri'
  );
  const [quickTotalInput, setQuickTotalInput] = useState<string>('4');
  const [allocMap, setAllocMap] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [currentPrice, setCurrentPrice] = useState<number>(25);
  const [currentlyCovered, setCurrentlyCovered] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Filters
  const [mealFilter, setMealFilter] = useState<'all' | MealType>(focus?.mealType ?? 'all');
  const [filterRoomId, setFilterRoomId] = useState<string>(focus?.roomId ?? 'all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);

  // Cancellation / Correction modal state
  const [cancelTarget, setCancelTarget] = useState<MealEntry | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [correctTarget, setCorrectTarget] = useState<MealEntry | null>(null);
  const [correctReason, setCorrectReason] = useState('');
  const [correctQuickQtyInput, setCorrectQuickQtyInput] = useState<string>('1');
  const [correctAllocMap, setCorrectAllocMap] = useState<Record<string, string>>({});

  const effectiveRoomId = isAdmin
    ? selectedRoomId || activeRooms[0]?.id || ''
    : currentUser.roomId ?? '';
  const roomMembers = members.filter((m) => m.roomId === effectiveRoomId && isOnMeal(m, editingEntry));

  useEffect(() => {
    if (!effectiveRoomId) return;
    tiffinRepository
      .resolveMealPrice(effectiveRoomId, mealType, mealDate, entryBillingUnit)
      .then(setCurrentPrice);
    tiffinRepository
      .isMealCoveredBySubscription(effectiveRoomId, mealType, mealDate)
      .then(setCurrentlyCovered);
  }, [effectiveRoomId, mealType, mealDate, entryBillingUnit]);

  // Same rules as updateMealEntry: an edited meal keeps its original rate and coverage
  const unitPrice =
    editingEntry?.billingUnit === entryBillingUnit ? editingEntry.priceSnapshot : currentPrice;
  const subCovered =
    editingEntry?.roomId === effectiveRoomId &&
    editingEntry.mealType === mealType &&
    editingEntry.mealDate === mealDate
      ? editingEntry.coveredBySubscription
      : currentlyCovered;

  const quickTotal = Math.max(0, Number(quickTotalInput) || 0);
  const detailedTotal = roomMembers.reduce((sum, m) => sum + (Number(allocMap[m.id]) || 0), 0);
  const computedTotal = entryMode === 'detailed' ? detailedTotal : quickTotal;
  const estimatedAmount = subCovered ? 0 : computedTotal * unitPrice;

  const closeComposer = () => {
    setComposerOpen(false);
    setEditingEntry(null);
    onClearInitialComposer?.();
  };

  useModalBackHandler(composerOpen && isAdmin, closeComposer);
  useModalBackHandler(Boolean(cancelTarget), () => setCancelTarget(null));
  useModalBackHandler(Boolean(correctTarget), () => setCorrectTarget(null));

  const handleOpenComposerClick = () => {
    if (activeRooms.length === 0) {
      onRedirectToAddRoom?.();
      return;
    }
    setEditingEntry(null);
    setSelectedRoomId(activeRooms[0]?.id ?? '');
    setMealType(getDefaultMealTypeForTime(settings.activeMealTypes));
    setMealDate(todayIso());
    setEntryMode('quick');
    setEntryBillingUnit(settings.billingUnit === 'tiffin' ? 'tiffin' : 'bhakri');
    setQuickTotalInput('1');
    setAllocMap({});
    setNotes('');
    setErrorMsg('');
    setComposerOpen(true);
  };

  const openEditMealModal = (entry: MealEntry, allMembers = members) => {
    setEditingEntry(entry);
    setSelectedRoomId(entry.roomId);
    setMealType(entry.mealType);
    setMealDate(entry.mealDate);
    setEntryMode(entry.entryMode);
    setEntryBillingUnit(entry.billingUnit === 'tiffin' ? 'tiffin' : 'bhakri');
    setQuickTotalInput(String(entry.totalQuantity));
    const rMembers = allMembers.filter((m) => m.roomId === entry.roomId && isOnMeal(m, entry));
    const map: Record<string, string> = {};
    for (const m of rMembers) {
      const found = entry.memberAllocations.find((a) => a.memberId === m.id);
      map[m.id] = found && found.quantity > 0 ? String(found.quantity) : '';
    }
    setAllocMap(map);
    setNotes(entry.notes ?? '');
    setErrorMsg('');
    setComposerOpen(true);
  };

  const focusEntryId = focus?.entryId;
  useEffect(() => {
    if (!focusEntryId) return;
    let isCurrent = true;
    void Promise.all([db.mealEntries.get(focusEntryId), db.members.toArray()]).then(
      ([entry, allMembers]) => {
        if (entry && isCurrent) openEditMealModal(entry, allMembers);
      }
    );
    return () => {
      isCurrent = false;
    };
  }, [focusEntryId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!effectiveRoomId) return;

    const allocations: MemberAllocation[] =
      entryMode === 'detailed'
        ? roomMembers
            .map((m) => ({
              memberId: m.id,
              memberName: m.name,
              quantity: Number(allocMap[m.id]) || 0,
            }))
            .filter((a) => a.quantity > 0)
        : [];

    const payload = {
      roomId: effectiveRoomId,
      mealType,
      mealDate,
      entryMode,
      totalQuantity: entryMode === 'quick' ? quickTotal : detailedTotal,
      memberAllocations: allocations,
      billingUnit: entryBillingUnit,
      notes,
    };

    try {
      if (editingEntry) {
        await tiffinRepository.updateMealEntry(editingEntry.id, payload, currentUser);
      } else {
        try {
          await tiffinRepository.createMealEntry(payload, currentUser);
        } catch (err) {
          if (!(err instanceof DuplicateMealError)) throw err;
          const { existing } = err;
          const addAnyway = window.confirm(
            `${mealLabel(existing.mealType, lang)} for this room on ${formatDisplayDate(existing.mealDate, lang)} is already entered (${existing.totalQuantity} ${unitLabel(existing.billingUnit, lang)}). Add another entry?`
          );
          if (!addAnyway) return;
          await tiffinRepository.createMealEntry({ ...payload, allowDuplicate: true }, currentUser);
        }
      }
      setNotes('');
      setAllocMap({});
      setQuickTotalInput('1');
      closeComposer();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save meal entry');
    }
  };

  const openCorrectModal = (entry: MealEntry) => {
    setCorrectTarget(entry);
    setCorrectReason('');
    setCorrectQuickQtyInput(String(entry.totalQuantity));
    const rMembers = members.filter((m) => m.roomId === entry.roomId && isOnMeal(m, entry));
    const map: Record<string, string> = {};
    for (const m of rMembers) {
      const found = entry.memberAllocations.find((a) => a.memberId === m.id);
      map[m.id] = found && found.quantity > 0 ? String(found.quantity) : '';
    }
    setCorrectAllocMap(map);
  };

  const submitCancellation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget || !cancelReason.trim()) return;
    await tiffinRepository.requestCancellation(cancelTarget.id, cancelReason, currentUser);
    setCancelTarget(null);
    setCancelReason('');
  };

  const correctQuickQtyNum = Math.max(0, Number(correctQuickQtyInput) || 0);

  const isCorrectionQtyChanged = (() => {
    if (!correctTarget) return false;
    if (correctTarget.entryMode === 'detailed') {
      const rMembers = members.filter((m) => m.roomId === correctTarget.roomId && isOnMeal(m, correctTarget));
      const total = rMembers.reduce((s, m) => s + (Number(correctAllocMap[m.id]) || 0), 0);
      if (total <= 0) return false;
      return rMembers.some((m) => {
        const orig =
          correctTarget.memberAllocations.find((a) => a.memberId === m.id)?.quantity ?? 0;
        return (Number(correctAllocMap[m.id]) || 0) !== orig;
      });
    }
    return correctQuickQtyNum > 0 && correctQuickQtyNum !== correctTarget.totalQuantity;
  })();

  const submitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctTarget || !isCorrectionQtyChanged) return;
    const rMembers = members.filter((m) => m.roomId === correctTarget.roomId && isOnMeal(m, correctTarget));
    const hasMemberAllocs = correctTarget.entryMode === 'detailed' && rMembers.length > 0;
    const requestedAllocations: MemberAllocation[] = hasMemberAllocs
      ? rMembers
          .map((m) => ({
            memberId: m.id,
            memberName: m.name,
            quantity: Number(correctAllocMap[m.id]) || 0,
          }))
          .filter((a) => a.quantity > 0)
      : [];

    await tiffinRepository.requestCorrection(
      {
        mealEntryId: correctTarget.id,
        reason: correctReason.trim() || 'Quantity updated',
        requestedTotalQuantity: hasMemberAllocs
          ? requestedAllocations.reduce((s, a) => s + a.quantity, 0)
          : correctQuickQtyNum,
        requestedMemberAllocations: requestedAllocations,
      },
      currentUser
    );
    setCorrectTarget(null);
  };

  const roomMap = new Map(rooms.map((r) => [r.id, r]));

  const scopedEntries = entries.filter((entry) => {
    if (!isAdmin && entry.roomId !== currentUser.roomId) return false;
    if (isMember && !entry.memberAllocations.some((a) => a.memberId === currentUser.memberId)) {
      return false;
    }
    return true;
  });

  const visibleEntries = scopedEntries.filter((entry) => {
    if (mealFilter !== 'all' && entry.mealType !== mealFilter) return false;
    if (isAdmin && filterRoomId !== 'all' && entry.roomId !== filterRoomId) return false;
    if (filterStatus !== 'all' && entry.status !== filterStatus) return false;
    return true;
  });

  const pendingRequests = isAdmin
    ? requests.filter((r) => r.status === 'pending')
    : [];

  const confirmScheduledMeal = async (sch: RecurringSchedule) => {
    const saving = tiffinRepository.createMealEntry(
      {
        roomId: sch.roomId,
        mealType: sch.mealType,
        mealDate: today,
        entryMode: sch.memberAllocations.length > 0 ? 'detailed' : 'quick',
        totalQuantity: sch.defaultQuantity,
        memberAllocations: sch.memberAllocations,
        notes: 'Confirmed from recurring schedule',
        scheduleId: sch.id,
      },
      currentUser
    );
    // Already entered, for example by a double tap: nothing more to do
    await saving.catch((err) => {
      if (!(err instanceof DuplicateMealError)) throw err;
    });
  };

  return (
    <div className="space-y-4">
      {/* Scheduled Occurrences to Confirm Today */}
      {!isMember && pendingSchedules.length > 0 && (
        <section className="soft-card stagger-card p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#3A2116]">
            <CalendarClock className="w-4 h-4 text-[#A8431F]" />
            <span>{t.dashboard.expectedSchedules}</span>
          </div>
          <div className="grid sm:grid-cols-2 gap-2.5">
            {pendingSchedules.map((sch) => {
              const room = roomMap.get(sch.roomId);
              return (
                <div
                  key={sch.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-2xl glass-subcard"
                >
                  <div>
                    <p className="text-sm font-semibold text-[#3A2116]">
                      {room?.name} • {mealLabel(sch.mealType, lang)}
                    </p>
                    <p className="text-xs text-[#755B4C]">
                      Expected: {sch.defaultQuantity} {unitLabel(settings.billingUnit, lang)}
                    </p>
                  </div>
                  <button
                    onClick={() => confirmScheduledMeal(sch)}
                    className="px-3.5 py-1.5 rounded-full glass-btn-sage text-xs font-semibold shrink-0"
                  >
                    {t.dashboard.confirmDelivered}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Admin Pending Cancellation / Correction Requests */}
      {isAdmin && pendingRequests.length > 0 && (
        <section className="soft-card stagger-card p-4 space-y-2.5">
          <h3 className="font-bold text-sm text-[#3A2116]">
            Pending Cancellation &amp; Correction Requests ({pendingRequests.length})
          </h3>
          <div className="grid sm:grid-cols-2 gap-2.5">
            {pendingRequests.map((req) => (
              <div
                key={req.id}
                className="p-3 rounded-2xl glass-subcard space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-[#3A2116]">
                      {roomMap.get(req.roomId)?.name} •{' '}
                      {req.type === 'cancellation'
                        ? 'Cancellation Request'
                        : 'Correction Request'}
                    </p>
                    <p className="text-xs text-[#755B4C]">
                      {req.type === 'correction'
                        ? `Qty: ${req.originalTotalQuantity} → ${req.requestedTotalQuantity} • `
                        : `Original Qty: ${req.originalTotalQuantity} • `}
                      {req.reason}
                    </p>
                  </div>
                  <StatusBadge
                    status={
                      req.type === 'cancellation'
                        ? 'cancellation_requested'
                        : 'correction_requested'
                    }
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() =>
                      tiffinRepository.reviewMealRequest(req.id, 'approved', currentUser)
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-full glass-btn-sage text-xs font-semibold"
                  >
                    <Check className="w-3.5 h-3.5" /> {t.common.approve}
                  </button>
                  <button
                    onClick={() =>
                      tiffinRepository.reviewMealRequest(req.id, 'rejected', currentUser)
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-full bg-rose-50/80 text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-100"
                  >
                    <X className="w-3.5 h-3.5" /> {t.common.reject}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Filter Pills Row (All | Breakfast | Lunch | Dinner) */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(['all', ...settings.activeMealTypes] as const).map((item) => {
          const active = mealFilter === item;
          return (
            <button
              key={item}
              onClick={() => setMealFilter(item)}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold shrink-0 transition duration-300 ${
                active
                  ? 'glass-btn-sage'
                  : 'glass-pill text-[#755B4C] hover:bg-white/80'
              }`}
            >
              {item === 'all' ? 'All' : mealLabel(item, lang)}
            </button>
          );
        })}
      </div>

      {/* Secondary Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {isAdmin && (
          <select
            value={filterRoomId}
            onChange={(e) => setFilterRoomId(e.target.value)}
            className="rounded-full glass-input px-3 py-2 text-xs font-medium text-[#3A2116]"
          >
            <option value="all">All Rooms</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        )}
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="rounded-full glass-input px-3 py-2 text-xs font-medium text-[#3A2116]"
        >
          <option value="all">All Status</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="cancellation_requested">Cancel Req</option>
          <option value="correction_requested">Correct Req</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {/* Header Row with + Log Meal Pill */}
      <div className="flex items-center justify-between pt-1">
        <h2 className="text-base font-bold text-[#3A2116]">
          All Meal Entries ({visibleEntries.length})
        </h2>
        {isAdmin && (
          <button
            onClick={handleOpenComposerClick}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full glass-btn-dark text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            {t.dashboard.quickAddMeal}
          </button>
        )}
      </div>

      {/* Meal Cards List */}
      <div className="space-y-3">
        {visibleEntries.length === 0 ? (
          <div className="soft-card p-8 text-center text-sm text-[#755B4C]">{t.common.noData}</div>
        ) : (
          visibleEntries.map((entry) => {
            const room = roomMap.get(entry.roomId);
            const memberAlloc = isMember
              ? entry.memberAllocations.find((a) => a.memberId === currentUser.memberId)
              : null;

            return (
              <div key={entry.id} className="soft-card stagger-card p-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#3A2116] text-white text-xs font-semibold">
                        {mealLabel(entry.mealType, lang)}
                      </span>
                      <span className="font-bold text-sm text-[#3A2116]">{room?.name}</span>
                      <StatusBadge status={entry.status} />
                      {entry.billId && (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-semibold">
                          Billed
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#755B4C]">
                      {formatDisplayDate(entry.mealDate, lang)} •{' '}
                      {isMember
                        ? `My Qty: ${memberAlloc?.quantity ?? 0}`
                        : `${entry.totalQuantity}`}{' '}
                      {unitLabel(entry.billingUnit, lang)} • Rate {formatCurrency(entry.priceSnapshot)}{' '}
                      • <strong className="text-[#3A2116]">{formatCurrency(entry.totalAmount)}</strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {isAdmin && entry.status === 'pending' && (
                      <>
                        <button
                          onClick={() =>
                            tiffinRepository.reviewMealEntry(entry.id, 'approved', currentUser)
                          }
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#A8431F] text-white text-xs font-semibold hover:bg-[#7A2F14]"
                        >
                          <Check className="w-3.5 h-3.5" /> {t.common.approve}
                        </button>
                        <button
                          onClick={() =>
                            tiffinRepository.reviewMealEntry(entry.id, 'rejected', currentUser)
                          }
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-100"
                        >
                          <X className="w-3.5 h-3.5" /> {t.common.reject}
                        </button>
                      </>
                    )}

                    {isAdmin &&
                      !entry.billId &&
                      (entry.status === 'pending' ||
                        entry.status === 'approved' ||
                        entry.status === 'rejected') && (
                        <button
                          onClick={() => openEditMealModal(entry)}
                          title={t.mealForm.editMeal}
                          aria-label={t.mealForm.editMeal}
                          className="w-8 h-8 rounded-full glass-btn-light flex items-center justify-center text-[#A8431F]"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      )}

                    {((!isMember && !isAdmin && entry.status === 'approved') ||
                      (isAdmin && entry.billId && entry.status === 'approved')) && (
                      <button
                        onClick={() => openCorrectModal(entry)}
                        title={t.mealForm.requestCorrect}
                        aria-label={t.mealForm.requestCorrect}
                        className="w-8 h-8 rounded-full glass-btn-light flex items-center justify-center text-[#A8431F]"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}

                    {!isMember && entry.status === 'approved' && (
                      <button
                        onClick={() => setCancelTarget(entry)}
                        title={t.mealForm.requestCancel}
                        aria-label={t.mealForm.requestCancel}
                        className="w-8 h-8 rounded-full glass-btn-light flex items-center justify-center text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      onClick={() =>
                        setExpandedAuditId(expandedAuditId === entry.id ? null : entry.id)
                      }
                      title="Audit history"
                      aria-label="Audit history"
                      className="w-8 h-8 rounded-full glass-btn-light flex items-center justify-center text-[#A8431F]"
                    >
                      <History className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {!isMember && entry.memberAllocations.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {entry.memberAllocations.map((a) => (
                      <span
                        key={a.memberId}
                        className="text-xs px-2.5 py-0.5 rounded-full bg-[#FFF8EE] border border-[#F0DFC8] text-[#3A2116]"
                      >
                        {a.memberName}: <strong>{a.quantity}</strong>
                      </span>
                    ))}
                  </div>
                )}

                {entry.notes && (
                  <p className="text-xs text-[#755B4C] border-l-2 border-[#F0DFC8] pl-2.5">
                    {entry.notes}
                  </p>
                )}

                {expandedAuditId === entry.id && (
                  <div className="pt-2 border-t border-[#FDEBCB] space-y-1">
                    {entry.auditTrail.map((a) => (
                      <p key={a.id} className="text-xs text-[#755B4C]">
                        • <strong>{formatAuditAction(a.action)}</strong> by {a.actorName} ({a.actorRole}) •{' '}
                        {new Date(a.timestamp).toLocaleString()}
                        {a.notes ? ` — "${a.notes}"` : ''}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Add / Edit Meal Modal / Sheet */}
      {composerOpen && isAdmin && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) closeComposer();
          }}
          className="fixed inset-0 z-50 bg-[#3A2116]/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleSubmit}
            className="glass-modal w-full sm:max-w-lg rounded-t-[28px] sm:rounded-[28px] p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#3A2116]">
                {editingEntry ? t.mealForm.editTitle : t.mealForm.title}
              </h3>
              <button
                type="button"
                onClick={closeComposer}
                className="w-8 h-8 rounded-full bg-[#FDEBCB] flex items-center justify-center text-[#3A2116]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {composerRooms.length === 0 ? (
              <div className="p-4 rounded-2xl bg-[#FFF8EE] border border-[#F0DFC8] text-xs text-[#755B4C] space-y-3">
                <p>
                  No active rooms yet. Please add a room first in the <strong>Rooms</strong> tab before logging meals.
                </p>
                {onRedirectToAddRoom && (
                  <button
                    type="button"
                    onClick={() => {
                      closeComposer();
                      setTimeout(() => onRedirectToAddRoom(), 50);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#A8431F] text-white text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" /> {t.rooms.addRoom}
                  </button>
                )}
              </div>
            ) : (
              <>
            <div className="inline-flex w-full rounded-full bg-[#FDEBCB] p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setEntryMode('quick')}
                className={`flex-1 py-1.5 rounded-full transition ${
                  entryMode === 'quick' ? 'bg-[#3A2116] text-white' : 'text-[#755B4C]'
                }`}
              >
                {t.mealForm.quickMode}
              </button>
              <button
                type="button"
                onClick={() => setEntryMode('detailed')}
                className={`flex-1 py-1.5 rounded-full transition ${
                  entryMode === 'detailed' ? 'bg-[#3A2116] text-white' : 'text-[#755B4C]'
                }`}
              >
                {t.mealForm.detailedMode}
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              {isAdmin && (
                <div>
                  <label className="block text-xs font-semibold text-[#755B4C] mb-1">
                    {t.common.room}
                  </label>
                  <select
                    value={effectiveRoomId}
                    onChange={(e) => {
                      setSelectedRoomId(e.target.value);
                      setAllocMap({});
                    }}
                    className="w-full rounded-2xl border border-[#F0DFC8] px-3 py-2 text-sm bg-white"
                  >
                    {composerRooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.primaryCustomerName})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#755B4C] mb-1">
                  {t.common.date}
                </label>
                <input
                  type="date"
                  max={today}
                  value={mealDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setMealDate(val > today ? today : val);
                  }}
                  className="w-full rounded-2xl glass-input px-3 py-2 text-sm"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#755B4C] mb-1.5">Meal Type</label>
              <div className="grid grid-cols-3 gap-2">
                {settings.activeMealTypes.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMealType(m)}
                    className={`py-2 rounded-full text-xs font-semibold border transition ${
                      mealType === m
                        ? 'bg-[#A8431F] text-white border-[#A8431F]'
                        : 'bg-white text-[#755B4C] border-[#F0DFC8]'
                    }`}
                  >
                    {mealLabel(m, lang)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#755B4C] mb-1.5">
                {t.setup.billingUnit}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['bhakri', 'tiffin'] as BillingUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setEntryBillingUnit(u)}
                    className={`py-2 rounded-full text-xs font-semibold transition ${
                      entryBillingUnit === u
                        ? 'glass-btn-sage'
                        : 'glass-pill text-[#755B4C]'
                    }`}
                  >
                    {unitLabel(u, lang)}
                  </button>
                ))}
              </div>
            </div>

            {entryMode === 'quick' ? (
              <div className="p-3.5 rounded-2xl bg-[#FFF8EE] border border-[#F0DFC8] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#3A2116]">
                    {t.mealForm.roomTotal} ({unitLabel(entryBillingUnit, lang)})
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    placeholder="1"
                    value={quickTotalInput}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) =>
                      setQuickTotalInput(e.target.value.replace(/[^0-9]/g, ''))
                    }
                    className="w-24 rounded-xl glass-input px-3 py-1.5 text-sm font-bold text-center"
                  />
                </div>
                <p className="text-xs text-[#755B4C]">{t.mealForm.quickHint}</p>
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl bg-[#FFF8EE] border border-[#F0DFC8] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#3A2116]">
                    {t.mealForm.memberAllocations}
                  </span>
                  <span className="text-xs text-[#755B4C]">{t.mealForm.autoTotalHint}</span>
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {roomMembers.map((member) => (
                    <div
                      key={member.id}
                      className="flex items-center justify-between bg-white px-3 py-2 rounded-xl border border-[#F0DFC8]"
                    >
                      <span className="text-sm font-medium text-[#3A2116]">
                        {member.name}
                        {member.isPrimary && (
                          <span className="ml-1.5 text-xs px-1.5 py-0.5 rounded-full bg-[#FDEBCB] text-[#A8431F] font-semibold">
                            Primary
                          </span>
                        )}
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="0"
                        value={allocMap[member.id] ?? ''}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => {
                          const val = e.target.value.replace(/[^0-9]/g, '');
                          setAllocMap((prev) => ({
                            ...prev,
                            [member.id]: val,
                          }));
                        }}
                        className="w-20 rounded-xl glass-input px-2 py-1 text-sm font-bold text-center"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <input
              type="text"
              placeholder={`${t.common.notes} (optional)`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-2xl border border-[#F0DFC8] px-3.5 py-2 text-sm"
            />

            <div className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-[#FDEBCB] text-xs">
              <span className="text-[#755B4C]">
                {t.mealForm.unitPrice}: <strong>{formatCurrency(unitPrice)}</strong>
                {subCovered && ` (${t.mealForm.subCovered})`}
              </span>
              <span className="font-extrabold text-sm text-[#A8431F]">
                {computedTotal} {unitLabel(entryBillingUnit, lang)} •{' '}
                {formatCurrency(estimatedAmount)}
              </span>
            </div>

            {errorMsg && <p className="text-xs text-rose-600 font-medium">{errorMsg}</p>}

            <button
              type="submit"
              className="w-full py-3 rounded-full glass-btn-dark font-semibold text-sm"
            >
              {editingEntry
                ? t.common.save
                : isAdmin
                  ? 'Save & Auto-Approve'
                  : 'Submit for Aunty Approval'}
            </button>
              </>
            )}
          </form>
        </div>
      )}

      {/* Cancellation Modal */}
      {cancelTarget && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setCancelTarget(null);
          }}
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <form
            onSubmit={submitCancellation}
            className="glass-modal rounded-[24px] max-w-md w-full p-5 space-y-4"
          >
            <h4 className="font-bold text-[#3A2116]">{t.mealForm.requestCancel}</h4>
            <p className="text-xs text-[#755B4C]">
              {roomMap.get(cancelTarget.roomId)?.name} • {mealLabel(cancelTarget.mealType, lang)} (
              {formatDisplayDate(cancelTarget.mealDate, lang)}). Original record is preserved for audit.
            </p>
            <textarea
              required
              rows={3}
              placeholder="Reason (e.g., Travelling out of town)"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="w-full rounded-2xl border border-[#F0DFC8] p-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="px-4 py-2 rounded-full border border-[#F0DFC8] text-xs font-semibold"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-full bg-[#3A2116] text-white text-xs font-semibold"
              >
                {t.common.submit}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Correction Modal */}
      {correctTarget && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setCorrectTarget(null);
          }}
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <form
            onSubmit={submitCorrection}
            className="glass-modal rounded-[24px] max-w-md w-full p-5 space-y-4"
          >
            <h4 className="font-bold text-[#3A2116]">{t.mealForm.requestCorrect}</h4>
            <p className="text-xs text-[#755B4C]">
              Original Qty: <strong>{correctTarget.totalQuantity}</strong>.{' '}
              {correctTarget.billId
                ? 'Note: Entry is on a bill; approved corrections create a traceable adjustment.'
                : 'Approved corrections update eligible billing.'}
            </p>
            {correctTarget.entryMode === 'detailed' ? (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {members
                  .filter((m) => m.roomId === correctTarget.roomId && isOnMeal(m, correctTarget))
                  .map((m) => (
                    <div key={m.id} className="flex items-center justify-between text-sm">
                      <span>{m.name}</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="0"
                        value={correctAllocMap[m.id] ?? ''}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => {
                          const val = e.target.value.replace(/[^0-9]/g, '');
                          setCorrectAllocMap((prev) => ({
                            ...prev,
                            [m.id]: val,
                          }));
                        }}
                        className="w-20 rounded-xl glass-input px-2 py-1 text-center"
                      />
                    </div>
                  ))}
              </div>
            ) : (
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder="1"
                value={correctQuickQtyInput}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  setCorrectQuickQtyInput(e.target.value.replace(/[^0-9]/g, ''))
                }
                className="w-full rounded-2xl glass-input px-3 py-2 text-sm"
              />
            )}
            <textarea
              rows={2}
              placeholder="Reason for correction (optional)"
              value={correctReason}
              onChange={(e) => setCorrectReason(e.target.value)}
              className="w-full rounded-2xl glass-input p-3 text-sm"
            />
            {!isCorrectionQtyChanged && (
              <p className="text-xs text-[#755B4C]">
                Change quantity above to submit a correction request.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCorrectTarget(null)}
                className="px-4 py-2 rounded-full glass-btn-light text-xs font-semibold text-[#3A2116]"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={!isCorrectionQtyChanged}
                className="px-4 py-2 rounded-full glass-btn-sage text-xs font-semibold disabled:opacity-40"
              >
                {t.common.submit}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
