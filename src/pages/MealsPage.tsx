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
import { tiffinRepository } from '../repositories/tiffinRepository';
import type {
  BillingUnit,
  MealEntry,
  MealEntryMode,
  MealType,
  MemberAllocation,
  RecurringSchedule,
} from '../types/domain';
import {
  formatCurrency,
  formatDisplayDate,
  getDefaultMealTypeForTime,
  todayIso,
} from '../utils/dateUtils';

export function MealsPage({
  initialComposerMealType,
  onClearInitialComposer,
  onRedirectToAddRoom,
}: {
  initialComposerMealType?: MealType | null;
  onClearInitialComposer?: () => void;
  onRedirectToAddRoom?: () => void;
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
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [mealType, setMealType] = useState<MealType>(
    () => initialComposerMealType ?? getDefaultMealTypeForTime(settings.activeMealTypes)
  );
  const [mealDate, setMealDate] = useState<string>(todayIso());
  const [entryMode, setEntryMode] = useState<MealEntryMode>('quick');
  const [entryBillingUnit, setEntryBillingUnit] = useState<BillingUnit>(
    settings.billingUnit === 'tiffin' ? 'tiffin' : 'bhakri'
  );
  const [quickTotal, setQuickTotal] = useState<number>(4);
  const [allocMap, setAllocMap] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState('');
  const [unitPrice, setUnitPrice] = useState<number>(25);
  const [subCovered, setSubCovered] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Filters
  const [mealFilter, setMealFilter] = useState<'all' | MealType>('all');
  const [filterRoomId, setFilterRoomId] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);

  // Cancellation / Correction modal state
  const [cancelTarget, setCancelTarget] = useState<MealEntry | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [correctTarget, setCorrectTarget] = useState<MealEntry | null>(null);
  const [correctReason, setCorrectReason] = useState('');
  const [correctQuickQty, setCorrectQuickQty] = useState<number>(1);
  const [correctAllocMap, setCorrectAllocMap] = useState<Record<string, number>>({});

  const effectiveRoomId = isAdmin
    ? selectedRoomId || activeRooms[0]?.id || ''
    : currentUser.roomId ?? '';
  const roomMembers = members.filter((m) => m.roomId === effectiveRoomId && m.isActive);

  useEffect(() => {
    if (!effectiveRoomId) return;
    tiffinRepository
      .resolveMealPrice(effectiveRoomId, mealType, mealDate, entryBillingUnit)
      .then(setUnitPrice);
    tiffinRepository
      .isMealCoveredBySubscription(effectiveRoomId, mealType, mealDate)
      .then(setSubCovered);
  }, [effectiveRoomId, mealType, mealDate, entryBillingUnit]);

  const detailedTotal = roomMembers.reduce((sum, m) => sum + (Number(allocMap[m.id]) || 0), 0);
  const computedTotal = entryMode === 'detailed' ? detailedTotal : quickTotal;
  const estimatedAmount = subCovered ? 0 : computedTotal * unitPrice;

  const closeComposer = () => {
    setComposerOpen(false);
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
    setMealType(getDefaultMealTypeForTime(settings.activeMealTypes));
    setEntryMode('quick');
    setEntryBillingUnit(settings.billingUnit === 'tiffin' ? 'tiffin' : 'bhakri');
    setComposerOpen(true);
  };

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

    try {
      await tiffinRepository.createMealEntry(
        {
          roomId: effectiveRoomId,
          mealType,
          mealDate,
          entryMode,
          totalQuantity: entryMode === 'quick' ? Number(quickTotal) : detailedTotal,
          memberAllocations: allocations,
          billingUnit: entryBillingUnit,
          notes,
        },
        currentUser
      );
      setNotes('');
      setAllocMap({});
      closeComposer();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save meal entry');
    }
  };

  const openCorrectModal = (entry: MealEntry) => {
    setCorrectTarget(entry);
    setCorrectReason('');
    setCorrectQuickQty(entry.totalQuantity);
    const rMembers = members.filter((m) => m.roomId === entry.roomId && m.isActive);
    const map: Record<string, number> = {};
    for (const m of rMembers) {
      const found = entry.memberAllocations.find((a) => a.memberId === m.id);
      map[m.id] = found?.quantity ?? 0;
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

  const isCorrectionQtyChanged = (() => {
    if (!correctTarget) return false;
    if (correctTarget.entryMode === 'detailed') {
      const rMembers = members.filter((m) => m.roomId === correctTarget.roomId && m.isActive);
      const total = rMembers.reduce((s, m) => s + (Number(correctAllocMap[m.id]) || 0), 0);
      if (total <= 0) return false;
      return rMembers.some((m) => {
        const orig =
          correctTarget.memberAllocations.find((a) => a.memberId === m.id)?.quantity ?? 0;
        return (Number(correctAllocMap[m.id]) || 0) !== orig;
      });
    }
    return correctQuickQty !== correctTarget.totalQuantity;
  })();

  const submitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctTarget || !isCorrectionQtyChanged) return;
    const rMembers = members.filter((m) => m.roomId === correctTarget.roomId && m.isActive);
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
          : correctQuickQty,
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
    await tiffinRepository.createMealEntry(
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
  };

  return (
    <div className="space-y-4">
      {/* Scheduled Occurrences to Confirm Today */}
      {!isMember && pendingSchedules.length > 0 && (
        <section className="soft-card stagger-card p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#191B18]">
            <CalendarClock className="w-4 h-4 text-[#3B5E3C]" />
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
                    <p className="text-sm font-semibold text-[#191B18]">
                      {room?.name} • {mealLabel(sch.mealType, lang)}
                    </p>
                    <p className="text-xs text-[#5E6E60]">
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
          <h3 className="font-bold text-sm text-[#191B18]">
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
                    <p className="text-sm font-bold text-[#191B18]">
                      {roomMap.get(req.roomId)?.name} •{' '}
                      {req.type === 'cancellation'
                        ? 'Cancellation Request'
                        : 'Correction Request'}
                    </p>
                    <p className="text-xs text-[#5E6E60]">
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
                  : 'glass-pill text-[#4D5C4F] hover:bg-white/80'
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
            className="rounded-full glass-input px-3 py-2 text-xs font-medium text-[#191B18]"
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
          className="rounded-full glass-input px-3 py-2 text-xs font-medium text-[#191B18]"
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
        <h2 className="text-base font-bold text-[#191B18]">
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
          <div className="soft-card p-8 text-center text-sm text-[#5E6E60]">{t.common.noData}</div>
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
                      <span className="px-2.5 py-0.5 rounded-full bg-[#191B18] text-white text-[11px] font-semibold">
                        {mealLabel(entry.mealType, lang)}
                      </span>
                      <span className="font-bold text-sm text-[#191B18]">{room?.name}</span>
                      <StatusBadge status={entry.status} />
                      {entry.billId && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold">
                          Billed
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#5E6E60]">
                      {formatDisplayDate(entry.mealDate, lang)} •{' '}
                      {isMember
                        ? `My Qty: ${memberAlloc?.quantity ?? 0}`
                        : `${entry.totalQuantity}`}{' '}
                      {unitLabel(entry.billingUnit, lang)} • Rate {formatCurrency(entry.priceSnapshot)}{' '}
                      • <strong className="text-[#191B18]">{formatCurrency(entry.totalAmount)}</strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {isAdmin && entry.status === 'pending' && (
                      <>
                        <button
                          onClick={() =>
                            tiffinRepository.reviewMealEntry(entry.id, 'approved', currentUser)
                          }
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#3B5E3C] text-white text-xs font-semibold hover:bg-[#2E4F32]"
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

                    {!isMember && entry.status === 'approved' && (
                      <>
                        <button
                          onClick={() => openCorrectModal(entry)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F4F8F4] text-[#3B5E3C] border border-[#DCE6DD] text-xs font-semibold hover:bg-[#E7F0E8]"
                        >
                          <Edit3 className="w-3 h-3" /> {t.mealForm.requestCorrect}
                        </button>
                        <button
                          onClick={() => setCancelTarget(entry)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-orange-50 text-orange-700 border border-orange-200 text-xs font-semibold hover:bg-orange-100"
                        >
                          <Trash2 className="w-3 h-3" /> {t.mealForm.requestCancel}
                        </button>
                      </>
                    )}

                    <button
                      onClick={() =>
                        setExpandedAuditId(expandedAuditId === entry.id ? null : entry.id)
                      }
                      title="Audit history"
                      aria-label="Audit history"
                      className="w-8 h-8 rounded-full glass-btn-light flex items-center justify-center text-[#3B5E3C]"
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
                        className="text-xs px-2.5 py-0.5 rounded-full bg-[#F4F8F4] border border-[#E2EBE3] text-[#191B18]"
                      >
                        {a.memberName}: <strong>{a.quantity}</strong>
                      </span>
                    ))}
                  </div>
                )}

                {entry.notes && (
                  <p className="text-xs text-[#5E6E60] border-l-2 border-[#D4E0D5] pl-2.5">
                    {entry.notes}
                  </p>
                )}

                {expandedAuditId === entry.id && (
                  <div className="pt-2 border-t border-[#EEF4EF] space-y-1">
                    {entry.auditTrail.map((a) => (
                      <p key={a.id} className="text-[11px] text-[#5E6E60]">
                        • <strong>{a.action}</strong> by {a.actorName} ({a.actorRole}) •{' '}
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

      {/* Add Meal Modal / Sheet */}
      {composerOpen && isAdmin && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) closeComposer();
          }}
          className="fixed inset-0 z-50 bg-[#191B18]/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleSubmit}
            className="glass-modal w-full sm:max-w-lg rounded-t-[28px] sm:rounded-[28px] p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#191B18]">{t.mealForm.title}</h3>
              <button
                type="button"
                onClick={closeComposer}
                className="w-8 h-8 rounded-full bg-[#EEF4EF] flex items-center justify-center text-[#191B18]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeRooms.length === 0 ? (
              <div className="p-4 rounded-2xl bg-[#F4F8F4] border border-[#DCE6DD] text-xs text-[#4E6450] space-y-3">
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
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#3B5E3C] text-white text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" /> {t.rooms.addRoom}
                  </button>
                )}
              </div>
            ) : (
              <>
            <div className="inline-flex w-full rounded-full bg-[#EEF4EF] p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setEntryMode('quick')}
                className={`flex-1 py-1.5 rounded-full transition ${
                  entryMode === 'quick' ? 'bg-[#191B18] text-white' : 'text-[#526054]'
                }`}
              >
                {t.mealForm.quickMode}
              </button>
              <button
                type="button"
                onClick={() => setEntryMode('detailed')}
                className={`flex-1 py-1.5 rounded-full transition ${
                  entryMode === 'detailed' ? 'bg-[#191B18] text-white' : 'text-[#526054]'
                }`}
              >
                {t.mealForm.detailedMode}
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              {isAdmin && (
                <div>
                  <label className="block text-xs font-semibold text-[#5E6E60] mb-1">
                    {t.common.room}
                  </label>
                  <select
                    value={effectiveRoomId}
                    onChange={(e) => {
                      setSelectedRoomId(e.target.value);
                      setAllocMap({});
                    }}
                    className="w-full rounded-2xl border border-[#DCE6DD] px-3 py-2 text-sm bg-white"
                  >
                    {activeRooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.primaryCustomerName})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#5E6E60] mb-1">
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
              <label className="block text-xs font-semibold text-[#5E6E60] mb-1.5">Meal Type</label>
              <div className="grid grid-cols-3 gap-2">
                {settings.activeMealTypes.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMealType(m)}
                    className={`py-2 rounded-full text-xs font-semibold border transition ${
                      mealType === m
                        ? 'bg-[#3B5E3C] text-white border-[#3B5E3C]'
                        : 'bg-white text-[#526054] border-[#DCE6DD]'
                    }`}
                  >
                    {mealLabel(m, lang)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5E6E60] mb-1.5">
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
                        : 'glass-pill text-[#4D5C4F]'
                    }`}
                  >
                    {unitLabel(u, lang)}
                  </button>
                ))}
              </div>
            </div>

            {entryMode === 'quick' ? (
              <div className="p-3.5 rounded-2xl bg-[#F4F8F4] border border-[#DCE6DD] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#191B18]">
                    {t.mealForm.roomTotal} ({unitLabel(entryBillingUnit, lang)})
                  </span>
                  <input
                    type="number"
                    min={1}
                    value={quickTotal}
                    onChange={(e) => setQuickTotal(Math.max(1, Number(e.target.value)))}
                    className="w-24 rounded-xl border border-[#DCE6DD] px-3 py-1.5 text-sm font-bold text-center bg-white"
                  />
                </div>
                <p className="text-xs text-[#5E6E60]">{t.mealForm.quickHint}</p>
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl bg-[#F4F8F4] border border-[#DCE6DD] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#191B18]">
                    {t.mealForm.memberAllocations}
                  </span>
                  <span className="text-[11px] text-[#5E6E60]">{t.mealForm.autoTotalHint}</span>
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {roomMembers.map((member) => (
                    <div
                      key={member.id}
                      className="flex items-center justify-between bg-white px-3 py-2 rounded-xl border border-[#E2EBE3]"
                    >
                      <span className="text-sm font-medium text-[#191B18]">
                        {member.name}
                        {member.isPrimary && (
                          <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-[#EEF4EF] text-[#3B5E3C] font-semibold">
                            Primary
                          </span>
                        )}
                      </span>
                      <input
                        type="number"
                        min={0}
                        value={allocMap[member.id] ?? 0}
                        onChange={(e) =>
                          setAllocMap((prev) => ({
                            ...prev,
                            [member.id]: Math.max(0, Number(e.target.value)),
                          }))
                        }
                        className="w-20 rounded-xl border border-[#DCE6DD] px-2 py-1 text-sm font-bold text-center"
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
              className="w-full rounded-2xl border border-[#DCE6DD] px-3.5 py-2 text-sm"
            />

            <div className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-[#EEF4EF] text-xs">
              <span className="text-[#4E6450]">
                {t.mealForm.unitPrice}: <strong>{formatCurrency(unitPrice)}</strong>
                {subCovered && ` (${t.mealForm.subCovered})`}
              </span>
              <span className="font-extrabold text-sm text-[#3B5E3C]">
                {computedTotal} {unitLabel(entryBillingUnit, lang)} •{' '}
                {formatCurrency(estimatedAmount)}
              </span>
            </div>

            {errorMsg && <p className="text-xs text-rose-600 font-medium">{errorMsg}</p>}

            <button
              type="submit"
              className="w-full py-3 rounded-full glass-btn-dark font-semibold text-sm"
            >
              {isAdmin ? 'Save & Auto-Approve' : 'Submit for Aunty Approval'}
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
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={submitCancellation}
            className="glass-modal rounded-[24px] max-w-md w-full p-5 space-y-4"
          >
            <h4 className="font-bold text-[#191B18]">{t.mealForm.requestCancel}</h4>
            <p className="text-xs text-[#5E6E60]">
              {roomMap.get(cancelTarget.roomId)?.name} • {mealLabel(cancelTarget.mealType, lang)} (
              {formatDisplayDate(cancelTarget.mealDate, lang)}). Original record is preserved for audit.
            </p>
            <textarea
              required
              rows={3}
              placeholder="Reason (e.g., Travelling out of town)"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="w-full rounded-2xl border border-[#DCE6DD] p-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="px-4 py-2 rounded-full border border-[#DCE6DD] text-xs font-semibold"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-full bg-[#191B18] text-white text-xs font-semibold"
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
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={submitCorrection}
            className="glass-modal rounded-[24px] max-w-md w-full p-5 space-y-4"
          >
            <h4 className="font-bold text-[#191B18]">{t.mealForm.requestCorrect}</h4>
            <p className="text-xs text-[#5E6E60]">
              Original Qty: <strong>{correctTarget.totalQuantity}</strong>.{' '}
              {correctTarget.billId
                ? 'Note: Entry is on a bill; approved corrections create a traceable adjustment.'
                : 'Approved corrections update eligible billing.'}
            </p>
            {correctTarget.entryMode === 'detailed' ? (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {members
                  .filter((m) => m.roomId === correctTarget.roomId && m.isActive)
                  .map((m) => (
                    <div key={m.id} className="flex items-center justify-between text-sm">
                      <span>{m.name}</span>
                      <input
                        type="number"
                        min={0}
                        value={correctAllocMap[m.id] ?? 0}
                        onChange={(e) =>
                          setCorrectAllocMap((prev) => ({
                            ...prev,
                            [m.id]: Math.max(0, Number(e.target.value)),
                          }))
                        }
                        className="w-20 rounded-xl border border-[#DCE6DD] px-2 py-1 text-center"
                      />
                    </div>
                  ))}
              </div>
            ) : (
              <input
                type="number"
                min={1}
                value={correctQuickQty}
                onChange={(e) => setCorrectQuickQty(Math.max(1, Number(e.target.value)))}
                className="w-full rounded-2xl border border-[#DCE6DD] px-3 py-2 text-sm"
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
              <p className="text-[11px] text-[#5E6E60]">
                Change quantity above to submit a correction request.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCorrectTarget(null)}
                className="px-4 py-2 rounded-full glass-btn-light text-xs font-semibold text-[#191B18]"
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
