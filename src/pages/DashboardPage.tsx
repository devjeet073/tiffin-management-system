import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CalendarClock,
  Check,
  Coffee,
  Moon,
  Plus,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { useApp } from '../context/useApp';
import { db } from '../db/database';
import { mealLabel, unitLabel } from '../i18n/translations';
import { tiffinRepository } from '../repositories/tiffinRepository';
import type { MealType, RecurringSchedule } from '../types/domain';
import { formatCurrency, formatDisplayDate, todayIso } from '../utils/dateUtils';

export function DashboardPage({
  onNavigate,
  onQuickLogMeal,
}: {
  onNavigate: (tab: 'meals' | 'rooms' | 'billing' | 'settings') => void;
  onQuickLogMeal: (mealType: MealType) => void;
}) {
  const { currentUser, settings, lang, t } = useApp();
  const today = todayIso();

  const rooms = useLiveQuery(() => db.rooms.toArray(), []) ?? [];
  const entries = useLiveQuery(() => db.mealEntries.toArray(), []) ?? [];
  const requests = useLiveQuery(() => db.mealRequests.toArray(), []) ?? [];
  const payments = useLiveQuery(() => db.payments.toArray(), []) ?? [];

  const [pendingSchedules, setPendingSchedules] = useState<RecurringSchedule[]>([]);

  useEffect(() => {
    tiffinRepository
      .getPendingScheduleOccurrences(
        today,
        currentUser.role === 'admin' ? undefined : currentUser.roomId
      )
      .then(setPendingSchedules);
  }, [today, currentUser.role, currentUser.roomId, entries.length]);

  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  const isAdmin = currentUser.role === 'admin';
  const isMember = currentUser.role === 'member';

  const visibleEntries = isAdmin
    ? entries
    : entries.filter((e) => e.roomId === currentUser.roomId);

  const todayEntries = visibleEntries.filter(
    (e) => e.mealDate === today && e.status !== 'rejected' && e.status !== 'cancelled'
  );

  const qtyForMeal = (m: MealType) =>
    todayEntries
      .filter((e) => e.mealType === m)
      .reduce((sum, e) => {
        if (isMember) {
          const mine = e.memberAllocations.find((a) => a.memberId === currentUser.memberId);
          return sum + (mine?.quantity ?? 0);
        }
        return sum + e.totalQuantity;
      }, 0);

  const breakfastQty = qtyForMeal('breakfast');
  const lunchQty = qtyForMeal('lunch');
  const dinnerQty = qtyForMeal('dinner');
  const totalTodayQty = breakfastQty + lunchQty + dinnerQty;

  const totalOutstanding = isAdmin
    ? rooms.reduce((s, r) => s + r.outstandingBalance, 0)
    : roomMap.get(currentUser.roomId ?? '')?.outstandingBalance ?? 0;

  const pendingMealApprovals = entries.filter((e) => e.status === 'pending');
  const pendingRequests = requests.filter((r) => r.status === 'pending');
  const pendingPayments = payments.filter((p) => p.status === 'pending');

  const todayBillableAmount = todayEntries.reduce((s, e) => s + e.totalAmount, 0);
  const approvedTodayCount = todayEntries.filter((e) => e.status === 'approved').length;
  const approvedPct =
    todayEntries.length > 0 ? Math.round((approvedTodayCount / todayEntries.length) * 100) : 100;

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

  const mealSlots: { type: MealType; icon: typeof Coffee; qty: number }[] = [
    { type: 'breakfast', icon: Coffee, qty: breakfastQty },
    { type: 'lunch', icon: UtensilsCrossed, qty: lunchQty },
    { type: 'dinner', icon: Moon, qty: dinnerQty },
  ];

  const todayLabel = formatDisplayDate(today, lang);

  const memberHistory = isMember
    ? visibleEntries.filter(
        (e) =>
          e.status === 'approved' &&
          e.memberAllocations.some((a) => a.memberId === currentUser.memberId)
      )
    : [];

  return (
    <div className="space-y-5">
      {/* Sage Hero Summary Card (matches reference card layout) */}
      <section className="sage-hero-card p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-4 flex-1 min-w-0">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#4E6450]">
                {isAdmin
                  ? t.dashboard.welcomeAdmin
                  : isMember
                    ? t.dashboard.welcomeMember
                    : t.dashboard.welcomeCustomer}
              </p>
            </div>

            {/* 3-Column Meal Breakdown with vertical dividers */}
            <div className="grid grid-cols-3 gap-2">
              <div className="border-l-2 border-[#3B5E3C] pl-2.5">
                <p className="text-[11px] font-medium text-[#4E6450]">
                  {mealLabel('breakfast', lang)}
                </p>
                <p className="text-sm sm:text-base font-bold text-[#191B18] mt-0.5">
                  {breakfastQty}
                </p>
              </div>
              <div className="border-l-2 border-[#5D825E] pl-2.5">
                <p className="text-[11px] font-medium text-[#4E6450]">
                  {mealLabel('lunch', lang)}
                </p>
                <p className="text-sm sm:text-base font-bold text-[#191B18] mt-0.5">
                  {lunchQty}
                </p>
              </div>
              <div className="border-l-2 border-[#84A585] pl-2.5">
                <p className="text-[11px] font-medium text-[#4E6450]">
                  {mealLabel('dinner', lang)}
                </p>
                <p className="text-sm sm:text-base font-bold text-[#191B18] mt-0.5">
                  {dinnerQty}
                </p>
              </div>
            </div>

            {/* Progress / Outstanding Bar */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('billing')}
                className="text-xs font-semibold text-[#191B18] hover:underline"
              >
                {isAdmin ? t.dashboard.totalOutstanding : t.dashboard.myOutstanding}:{' '}
                <span className="text-[#2E4F32] font-bold">
                  {formatCurrency(totalOutstanding, settings.currencySymbol)}
                </span>
              </button>
              <div className="flex-1 min-w-[110px] h-2.5 rounded-full bg-white/75 overflow-hidden border border-[#C6D8C8]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#3B5E3C] to-[#749B75] transition-all"
                  style={{ width: `${Math.max(12, approvedPct)}%` }}
                />
              </div>
            </div>
          </div>

          {/* Right Ring Gauge */}
          <div className="shrink-0 flex flex-col items-center justify-center w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-white/75 border-[6px] border-[#8FB091] shadow-inner text-center px-1">
            <span className="text-xl sm:text-2xl font-extrabold text-[#191B18] leading-none">
              {totalTodayQty}
            </span>
            <span className="text-[10px] font-semibold text-[#4E6450] mt-1 leading-tight">
              {unitLabel(settings.billingUnit, lang)}
              <br />
              Today
            </span>
          </div>
        </div>
      </section>

      {/* Getting Started Empty State when no rooms exist */}
      {isAdmin && rooms.length === 0 && (
        <section className="soft-card p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#191B18]">
              Fresh Ledger Ready — Add Your First Room
            </h3>
            <p className="text-xs text-[#5E6E60] mt-0.5">
              Create rooms and add members so you and your customers can start logging daily meals.
            </p>
          </div>
          <button
            onClick={() => onNavigate('rooms')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#3B5E3C] text-white text-xs font-semibold hover:bg-[#2E4F32]"
          >
            <Plus className="w-3.5 h-3.5" />
            {t.rooms.addRoom}
          </button>
        </section>
      )}

      {/* Today's Meals Section */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-base font-bold text-[#191B18]">{t.dashboard.todayMeals}</h2>
          <span className="text-xs font-medium text-[#5E6E60]">{todayLabel}</span>
        </div>

        {/* Quick Top Pill Row (matches Dinner + Add Dinner pill in reference) */}
        {!isMember && (
          <div className="soft-card px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-[#EEF4EF] text-[#3B5E3C] flex items-center justify-center shrink-0">
                <UtensilsCrossed className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#191B18] truncate">
                  {todayEntries.length} Entries Logged Today
                </p>
                <p className="text-xs text-[#5E6E60] truncate">
                  Billable value: {formatCurrency(todayBillableAmount, settings.currencySymbol)}
                </p>
              </div>
            </div>
            <button
              onClick={() => onQuickLogMeal('lunch')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#191B18] text-white text-xs font-semibold hover:bg-[#2E322D] shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {t.dashboard.quickAddMeal}
            </button>
          </div>
        )}

        {/* Meal Slot Cards (Breakfast, Lunch, Dinner) */}
        <div className="space-y-3">
          {mealSlots
            .filter((slot) => settings.activeMealTypes.includes(slot.type))
            .map((slot) => {
              const Icon = slot.icon;
              const slotEntries = todayEntries.filter((e) => e.mealType === slot.type);
              const detailSummary =
                slotEntries.length === 0
                  ? 'No entries logged yet for today'
                  : slotEntries
                      .map((e) => {
                        const rName = roomMap.get(e.roomId)?.name ?? 'Room';
                        if (isMember) {
                          const mine = e.memberAllocations.find(
                            (a) => a.memberId === currentUser.memberId
                          );
                          return `${rName}: ${mine?.quantity ?? 0} ${unitLabel(e.billingUnit, lang)}`;
                        }
                        if (e.memberAllocations.length > 0) {
                          return `${rName}: ${e.memberAllocations
                            .map((a) => `${a.memberName} ${a.quantity}`)
                            .join(', ')}`;
                        }
                        return `${rName}: ${e.totalQuantity} ${unitLabel(e.billingUnit, lang)}`;
                      })
                      .join(' • ');

              return (
                <div
                  key={slot.type}
                  className="soft-card p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-full bg-[#EEF4EF] text-[#3B5E3C] flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                        <span className="font-bold text-base text-[#191B18]">
                          {mealLabel(slot.type, lang)}
                        </span>
                      </div>
                      <span className="text-lg font-extrabold text-[#191B18] tabular-nums">
                        {slot.qty}{' '}
                        <span className="text-xs font-medium text-[#5E6E60]">
                          {unitLabel(settings.billingUnit, lang)}
                        </span>
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs text-[#5E6E60] border-l-2 border-[#D4E0D5] pl-2.5 line-clamp-2">
                        {detailSummary}
                      </p>
                      {!isMember && (
                        <button
                          onClick={() => onQuickLogMeal(slot.type)}
                          aria-label={`Add ${slot.type}`}
                          className="w-9 h-9 rounded-full bg-[#3B5E3C] text-white flex items-center justify-center shrink-0 hover:bg-[#2E4F32] shadow-xs active:scale-95 transition"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
        </div>
      </section>

      {/* Scheduled Occurrences to Confirm Today */}
      {!isMember && pendingSchedules.length > 0 && (
        <section className="soft-card p-4 space-y-3">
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
                  className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#F4F8F4] border border-[#DCE6DD]"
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
                    className="px-3.5 py-1.5 rounded-full bg-[#3B5E3C] text-white text-xs font-semibold hover:bg-[#2E4F32] shrink-0"
                  >
                    {t.dashboard.confirmDelivered}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Admin Action Queues (Only shown when items wait for Aunty) */}
      {isAdmin &&
        (pendingMealApprovals.length > 0 ||
          pendingRequests.length > 0 ||
          pendingPayments.length > 0) && (
          <div className="grid lg:grid-cols-2 gap-4">
            {(pendingMealApprovals.length > 0 || pendingRequests.length > 0) && (
              <section className="soft-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm text-[#191B18]">
                    {t.dashboard.pendingApprovals} (
                    {pendingMealApprovals.length + pendingRequests.length})
                  </h3>
                  <button
                    onClick={() => onNavigate('meals')}
                    className="text-xs text-[#3B5E3C] font-semibold hover:underline"
                  >
                    View all
                  </button>
                </div>
                <div className="space-y-2.5">
                  {pendingMealApprovals.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-3 rounded-2xl bg-[#F7FAF7] border border-[#E2EBE3] space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-[#191B18]">
                            {roomMap.get(entry.roomId)?.name} • {mealLabel(entry.mealType, lang)}
                          </p>
                          <p className="text-xs text-[#5E6E60]">
                            {formatDisplayDate(entry.mealDate, lang)} • {entry.totalQuantity}{' '}
                            {unitLabel(entry.billingUnit, lang)} ({formatCurrency(entry.totalAmount)})
                          </p>
                        </div>
                        <StatusBadge status={entry.status} />
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() =>
                            tiffinRepository.reviewMealEntry(entry.id, 'approved', currentUser)
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-full bg-[#3B5E3C] text-white text-xs font-semibold hover:bg-[#2E4F32]"
                        >
                          <Check className="w-3.5 h-3.5" /> {t.common.approve}
                        </button>
                        <button
                          onClick={() =>
                            tiffinRepository.reviewMealEntry(entry.id, 'rejected', currentUser)
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-100"
                        >
                          <X className="w-3.5 h-3.5" /> {t.common.reject}
                        </button>
                      </div>
                    </div>
                  ))}

                  {pendingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2"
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
                          className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-full bg-[#3B5E3C] text-white text-xs font-semibold hover:bg-[#2E4F32]"
                        >
                          <Check className="w-3.5 h-3.5" /> {t.common.approve}
                        </button>
                        <button
                          onClick={() =>
                            tiffinRepository.reviewMealRequest(req.id, 'rejected', currentUser)
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-100"
                        >
                          <X className="w-3.5 h-3.5" /> {t.common.reject}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {pendingPayments.length > 0 && (
              <section className="soft-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm text-[#191B18]">
                    {t.dashboard.pendingPayments} ({pendingPayments.length})
                  </h3>
                  <button
                    onClick={() => onNavigate('billing')}
                    className="text-xs text-[#3B5E3C] font-semibold hover:underline"
                  >
                    Open Billing
                  </button>
                </div>
                <div className="space-y-2.5">
                  {pendingPayments.map((pay) => (
                    <div
                      key={pay.id}
                      className="p-3 rounded-2xl bg-[#F7FAF7] border border-[#E2EBE3] space-y-2"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="text-sm font-bold text-[#191B18]">
                            {roomMap.get(pay.roomId)?.name} • {formatCurrency(pay.amount)} (
                            {pay.method.toUpperCase()})
                          </p>
                          <p className="text-xs text-[#5E6E60]">
                            {formatDisplayDate(pay.paymentDate, lang)} • {pay.submittedByName}
                            {pay.transactionRef ? ` • ${pay.transactionRef}` : ''}
                          </p>
                        </div>
                        <StatusBadge status={pay.status} />
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() =>
                            tiffinRepository.verifyPayment(pay.id, 'verified', currentUser)
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-full bg-[#3B5E3C] text-white text-xs font-semibold hover:bg-[#2E4F32]"
                        >
                          <Check className="w-3.5 h-3.5" /> Verify
                        </button>
                        <button
                          onClick={() =>
                            tiffinRepository.verifyPayment(pay.id, 'rejected', currentUser)
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-100"
                        >
                          <X className="w-3.5 h-3.5" /> Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

      {/* Member Personal History */}
      {isMember && (
        <section className="soft-card p-4 space-y-3">
          <h3 className="font-bold text-sm text-[#191B18]">My Personal Meal Allocations</h3>
          {memberHistory.length === 0 ? (
            <p className="text-xs text-[#5E6E60] py-4 text-center">{t.common.noData}</p>
          ) : (
            <div className="divide-y divide-[#EEF4EF]">
              {memberHistory.map((entry) => {
                const mine = entry.memberAllocations.find(
                  (a) => a.memberId === currentUser.memberId
                );
                return (
                  <div key={entry.id} className="py-2.5 flex items-center justify-between text-sm">
                    <div>
                      <p className="font-semibold text-[#191B18]">
                        {mealLabel(entry.mealType, lang)} • {formatDisplayDate(entry.mealDate, lang)}
                      </p>
                      <p className="text-xs text-[#5E6E60]">
                        {entry.notes || 'Room meal allocation'}
                      </p>
                    </div>
                    <span className="font-bold text-[#3B5E3C]">
                      {mine?.quantity ?? 0} {unitLabel(entry.billingUnit, lang)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
