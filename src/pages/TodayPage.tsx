import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Plus,
} from 'lucide-react';
import { Bi } from '../components/Bi';
import { BilledMealSheet } from '../components/BilledMealSheet';
import { RoomMealsCard, type RowEdit } from '../components/RoomMealsCard';
import { Sheet } from '../components/Sheet';
import { useApp } from '../context/useApp';
import { useSwipe } from '../hooks/useSwipe';
import { getT, mealLabel, unitLabel } from '../i18n/translations';
import { tiffinRepository } from '../repositories/tiffinRepository';
import {
  loadMistakeReports,
  loadTodayRows,
  needsSave,
  saveTodayRows,
  type MistakeReport,
  type RowChange,
  type TodayRow,
} from '../repositories/todaySheet';
import type { BillingUnit, MealType } from '../types/domain';
import {
  addDaysIso,
  formatDisplayDate,
  formatShortDate,
  getDefaultMealTypeForTime,
  todayIso,
} from '../utils/dateUtils';
import type { MealFocus } from './MealsPage';

/** Lets a closing sheet finish its history step before the page changes */
const SHEET_CLOSE_MS = 60;
/** A meal opened from a notification stays, although the app only just came on screen */
const KEEP_OPENED_MS = 5000;
const DAY_BUTTON =
  'min-h-14 px-2 py-1.5 rounded-2xl glass-btn-light flex items-center gap-1 disabled:opacity-40';

type SimpleTextKey = keyof ReturnType<typeof getT>['simple'];
type Question = { kind: 'leave'; go: () => void } | { kind: 'remove'; then?: () => void };

const rowKey = (row: TodayRow) => `${row.room.id}|${row.mealType}`;

/** Asks before leaving with unsaved numbers. Returns true when it takes over. */
export type LeaveGuard = (go: () => void) => boolean;

export function TodayPage({
  start,
  setLeaveGuard,
  onAddRoom,
  onOpenMeal,
}: {
  /** The day and meal to open first, from a tapped reminder */
  start?: { mealType: MealType; date: string };
  setLeaveGuard: (guard: LeaveGuard | null) => void;
  onAddRoom: () => void;
  onOpenMeal: (focus: MealFocus) => void;
}) {
  const { currentUser, settings, lang, t } = useApp();
  const [chosenDate, setChosenDate] = useState<string | null>(start?.date ?? null);
  const [askedMeal, setAskedMeal] = useState(start);
  const [openedAt] = useState(() => Date.now());
  const [edits, setEdits] = useState<Record<string, RowEdit>>({});
  const [failures, setFailures] = useState<Record<string, 'changed' | 'error'>>({});
  const [message, setMessage] = useState<{ key: SimpleTextKey; ok: boolean } | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [billedRow, setBilledRow] = useState<TodayRow | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const today = todayIso();
  const date = chosenDate ?? today;
  const mealTypes = settings.activeMealTypes;
  const mealNow =
    askedMeal?.date === date
      ? askedMeal.mealType
      : date === today
        ? getDefaultMealTypeForTime(mealTypes)
        : null;
  const sheetKey = `${date}|${mealTypes.join()}`;

  const sheet = useLiveQuery(
    async () => ({ key: sheetKey, rows: await loadTodayRows(date, mealTypes) }),
    [sheetKey]
  );
  // While another day loads, the previous day's rows must not be shown or saved
  const rows = sheet?.key === sheetKey ? sheet.rows : undefined;
  const reports = useLiveQuery(loadMistakeReports, []) ?? [];

  const changes: RowChange[] = (rows ?? []).map((row) => {
    const edit = row.lock ? undefined : edits[rowKey(row)];
    return {
      row,
      quantity: edit?.quantity ?? row.quantity,
      unit: (row.state === 'new' && edit?.unit) || row.unit,
    };
  });
  const isDirty = changes.some((c) => c.quantity !== c.row.quantity || c.unit !== c.row.unit);
  const removed = changes.filter((c) => !c.row.lock && c.row.state !== 'new' && c.quantity === 0);

  const guard: LeaveGuard = (go) => {
    if (savingRef.current) return true;
    if (!isDirty) return false;
    setQuestion({ kind: 'leave', go });
    return true;
  };
  useEffect(() => {
    setLeaveGuard(guard);
    return () => setLeaveGuard(null);
  });

  // An app left open since the morning should not still show breakfast in the evening
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || isDirty || savingRef.current) return;
      if (start && Date.now() - openedAt < KEEP_OPENED_MS) return;
      setChosenDate(null);
      setAskedMeal(undefined);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [isDirty, start, openedAt]);

  const clearEdits = () => {
    setEdits({});
    setFailures({});
    setMessage(null);
  };

  const show = (next: string) => {
    const go = () => {
      clearEdits();
      setChosenDate(next);
    };
    if (!guard(go)) go();
  };

  const { area, contentRef } = useSwipe({
    position: date,
    canGo: (step) => step < 0 || date < today,
    onGo: (step) => show(addDaysIso(date, step)),
  });

  const edit = (key: string, change: RowEdit) => {
    setEdits((prev) => ({ ...prev, [key]: { ...prev[key], ...change } }));
    setMessage(null);
  };

  const store = async (then?: () => void) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    // Hold every number still: the list reloads after each room is stored
    setEdits(
      Object.fromEntries(
        changes
          .filter((c) => !c.row.lock)
          .map((c) => [rowKey(c.row), { quantity: c.quantity, unit: c.unit }])
      )
    );
    const result = await saveTodayRows(changes, date, currentUser);
    const failed = Object.fromEntries(result.failed.map((f) => [`${f.roomId}|${f.mealType}`, f.reason]));
    setEdits((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => failed[id])));
    setFailures(failed);
    savingRef.current = false;
    setSaving(false);
    if (result.failed.length > 0) {
      setMessage({ key: 'someFailed', ok: false });
      return;
    }
    setMessage({ key: 'saved', ok: true });
    then?.();
  };

  const save = (then?: () => void) => {
    if (!changes.some(needsSave)) {
      const isEmpty = changes.every((c) => c.row.state === 'new');
      setMessage(
        isEmpty ? { key: 'nothingToSave', ok: false } : { key: 'allSaved', ok: true }
      );
      then?.();
      return;
    }
    if (removed.length > 0) setQuestion({ kind: 'remove', then });
    else void store(then);
  };

  /** Meals that need more than − and + open in a form of their own */
  const openRow = (row: TodayRow) => {
    if (row.lock === 'billed') {
      setBilledRow(row);
      return;
    }
    const go = () =>
      onOpenMeal({
        roomId: row.room.id,
        mealType: row.mealType,
        entryId: row.lock === 'split' ? row.entry?.id : undefined,
      });
    if (!guard(go)) go();
  };

  /** Runs after the open sheet has closed */
  const closeThen = (action: () => void) => {
    setQuestion(null);
    window.setTimeout(action, SHEET_CLOSE_MS);
  };

  const rooms = [...new Map(changes.map((c) => [c.row.room.id, c.row.room])).values()];
  const totals = mealTypes.map((mealType) => ({
    mealType,
    text: (['bhakri', 'tiffin'] as BillingUnit[])
      .map((unit) => ({
        unit,
        count: changes
          .filter((c) => c.row.mealType === mealType && c.unit === unit)
          .reduce((sum, c) => sum + c.quantity, 0),
      }))
      .filter((x) => x.count > 0)
      .map((x) => `${x.count} ${unitLabel(x.unit, lang)}`)
      .join(' + '),
  }));

  return (
    <div className="flex-1 flex flex-col space-y-3">
      {reports.map((report) => (
        <MistakeCard key={report.request.id} report={report} />
      ))}

      {/* The top bar already shows this */}
      <h1 className="sr-only">{formatDisplayDate(date, lang)}</h1>

      {/* Fills the screen down to the Save button, so a finger can swipe anywhere */}
      <div
        {...area}
        className="-mx-4 px-4 sm:-mx-6 sm:px-6 flex-1 pb-36 overflow-x-clip touch-pan-y space-y-3"
      >
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => show(addDaysIso(date, -1))}
            className={`${DAY_BUTTON} justify-start text-left`}
          >
            <ChevronLeft className="w-6 h-6 shrink-0" aria-hidden="true" />
            <DayLabel label={t.simple.dayBefore} date={addDaysIso(date, -1)} />
          </button>
          {/* Meals are written on the day itself or later, so tomorrow cannot be opened */}
          <button
            type="button"
            disabled={date >= today}
            onClick={() => show(addDaysIso(date, 1))}
            className={`${DAY_BUTTON} justify-end text-right`}
          >
            <DayLabel label={t.simple.dayAfter} date={addDaysIso(date, 1)} />
            <ChevronRight className="w-6 h-6 shrink-0" aria-hidden="true" />
          </button>
        </div>

        <div ref={contentRef} className="space-y-3">
          {/* The top bar shows today's date, so another day must be clear before Masi writes */}
          {date !== today && (
            <p className="rounded-2xl bg-terracotta text-white px-4 py-2.5 text-center text-lg font-semibold">
              {date === addDaysIso(today, -1) && `${t.simple.yesterday} · `}
              {formatDisplayDate(date, lang)}
            </p>
          )}

          {rows?.length === 0 && (
            <section className="soft-card p-6 text-center space-y-4">
              <p className="text-lg font-semibold">
                <Bi text={(x) => x.simple.noRooms} />
              </p>
              <button
                type="button"
                onClick={onAddRoom}
                className="w-full min-h-14 rounded-2xl glass-btn-dark text-lg font-bold inline-flex items-center justify-center gap-2"
              >
                <Plus className="w-6 h-6" aria-hidden="true" />
                <Bi text={(x) => x.simple.addFirstRoom} smallClass="text-white" />
              </button>
            </section>
          )}

          <ul className="space-y-3">
            {rooms.map((room) => (
              <RoomMealsCard
                key={room.id}
                room={room}
                mealNow={mealNow}
                rows={changes.filter((c) => c.row.room.id === room.id).map((change) => ({
                  change,
                  isChanged:
                    change.quantity !== change.row.quantity || change.unit !== change.row.unit,
                  failure: failures[rowKey(change.row)],
                  onEdit: (next) => !savingRef.current && edit(rowKey(change.row), next),
                  onOpen: () => openRow(change.row),
                }))}
              />
            ))}
          </ul>

          {rooms.length > 1 && totals.some((x) => x.text) && (
            <section className="soft-card px-4 py-3">
              <h2 className="text-lg font-bold">
                <Bi text={(x) => x.simple.total} />
              </h2>
              <dl className="mt-1 text-lg">
                {totals.map(({ mealType, text }) => (
                  <div key={mealType} className="flex justify-between gap-3 py-0.5">
                    <dt>{mealLabel(mealType, lang)}</dt>
                    <dd className="font-semibold tabular-nums">{text || 0}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>
      </div>

      {rows && rows.length > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 px-4 pt-3 pb-3 bg-cream border-t border-line">
          <div className="max-w-2xl mx-auto space-y-2">
            <div aria-live="polite">
              {message && (
                <p
                  className={`text-base font-semibold rounded-2xl px-4 py-2 flex items-center gap-2 ${
                    message.ok ? 'bg-leaf-tint text-leaf' : 'bg-rose-50 text-rose-800'
                  }`}
                >
                  {message.ok && <CheckCircle2 className="w-6 h-6 shrink-0" aria-hidden="true" />}
                  <Bi text={(x) => x.simple[message.key]} smallClass="text-inherit" />
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => save()}
              className="w-full min-h-14 px-4 rounded-2xl glass-btn-dark text-xl font-bold disabled:opacity-70"
            >
              {saving
                ? t.simple.saving
                : `${t.simple.save}${lang === 'gu' ? ' Save' : ''}`}
            </button>
          </div>
        </div>
      )}

      {question?.kind === 'leave' && (
        <Sheet title={<Bi text={(x) => x.simple.saveFirst} />} onClose={() => setQuestion(null)}>
          <button
            type="button"
            onClick={() => closeThen(() => save(question.go))}
            className="w-full min-h-14 rounded-2xl glass-btn-dark text-lg font-bold"
          >
            <Bi text={(x) => x.simple.save} smallClass="text-white" />
          </button>
          <button
            type="button"
            onClick={() =>
              closeThen(() => {
                clearEdits();
                question.go();
              })
            }
            className="w-full min-h-14 rounded-2xl glass-btn-light text-lg font-semibold"
          >
            <Bi text={(x) => x.simple.dontSave} smallClass="text-inherit" />
          </button>
        </Sheet>
      )}

      {question?.kind === 'remove' && (
        <Sheet title={<Bi text={(x) => x.simple.removeTitle} />} onClose={() => setQuestion(null)}>
          <ul className="space-y-1 text-lg font-semibold">
            {removed.map(({ row }) => (
              <li key={rowKey(row)}>
                {row.room.name} · {mealLabel(row.mealType, lang)} · {row.quantity} {unitLabel(row.unit, lang)}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => closeThen(() => void store(question.then))}
            className="w-full min-h-14 rounded-2xl bg-rose-700 text-white text-lg font-bold"
          >
            <Bi text={(x) => x.simple.removeYes} smallClass="text-white" />
          </button>
          <button
            type="button"
            onClick={() => setQuestion(null)}
            className="w-full min-h-14 rounded-2xl glass-btn-light text-lg font-semibold"
          >
            <Bi text={(x) => x.simple.no} smallClass="text-inherit" />
          </button>
        </Sheet>
      )}

      {billedRow?.entry && (
        <BilledMealSheet
          roomName={billedRow.room.name}
          entry={billedRow.entry}
          onClose={(isSaved) => {
            setBilledRow(null);
            if (isSaved) setMessage({ key: 'saved', ok: true });
          }}
        />
      )}
    </div>
  );
}

function DayLabel({ label, date }: { label: string; date: string }) {
  const { lang } = useApp();
  return (
    <span className="leading-tight">
      <span className="block text-base">{label}</span>
      <span className="block text-lg font-bold">{formatShortDate(date, lang)}</span>
    </span>
  );
}

function MistakeCard({ report }: { report: MistakeReport }) {
  const { currentUser, lang } = useApp();
  const [isBusy, setIsBusy] = useState(false);
  const { request, entry, room } = report;

  // The total alone would not show that one person's number moved to another
  const before = new Map(request.originalMemberAllocations.map((a) => [a.memberId, a]));
  const after = new Map((request.requestedMemberAllocations ?? []).map((a) => [a.memberId, a]));
  const people =
    request.type === 'correction' && after.size > 0
      ? [...new Map([...before, ...after]).values()]
          .map((a) => ({
            ...a,
            from: before.get(a.memberId)?.quantity ?? 0,
            to: after.get(a.memberId)?.quantity ?? 0,
          }))
          .filter((a) => a.from !== a.to)
      : [];

  const sentence = (language: 'en' | 'gu') => {
    const { simple } = getT(language);
    const meal = `${room.name}, ${mealLabel(entry.mealType, language)}, ${formatDisplayDate(entry.mealDate, language)}`;
    if (request.type === 'cancellation') return `${meal}: ${simple.didNotTake}`;
    return people.length > 0
      ? meal
      : `${meal}: ${request.requestedTotalQuantity}, ${simple.notNumber} ${request.originalTotalQuantity}?`;
  };

  const answer = async (decision: 'approved' | 'rejected') => {
    setIsBusy(true);
    try {
      await tiffinRepository.reviewMealRequest(request.id, decision, currentUser);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <section className="soft-card border-2! border-terracotta! p-4 space-y-3">
      <div className="text-base text-terracotta-dark font-semibold">
        <Bi text={(x) => x.simple.mistake} />
      </div>
      <p className="text-lg font-bold leading-snug">
        {sentence(lang)}
        {lang === 'gu' && (
          <span lang="en" className="block text-base font-normal text-soft-ink">
            {sentence('en')}
          </span>
        )}
      </p>
      {people.length > 0 && (
        <ul className="text-lg">
          {people.map((p) => (
            <li key={p.memberId}>
              {p.memberName}: {p.from} → <strong>{p.to}</strong>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          disabled={isBusy}
          onClick={() => answer('approved')}
          className="min-h-14 rounded-2xl glass-btn-dark text-lg font-bold"
        >
          <Bi text={(x) => x.simple.yes} smallClass="text-white" />
        </button>
        <button
          type="button"
          disabled={isBusy}
          onClick={() => answer('rejected')}
          className="min-h-14 rounded-2xl glass-btn-light text-lg font-bold"
        >
          <Bi text={(x) => x.simple.no} smallClass="text-inherit" />
        </button>
      </div>
    </section>
  );
}
