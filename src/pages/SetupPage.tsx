import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CalendarClock,
  Cloud,
  Database,
  Download,
  IndianRupee,
  Lock,
  RefreshCw,
  Repeat,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/useApp';
import { db } from '../db/database';
import { clearAllDataFresh, resetAndSeedDemoData } from '../db/seed';
import { mealLabel, WEEKDAY_NAMES } from '../i18n/translations';
import { tiffinRepository } from '../repositories/tiffinRepository';
import { countUnsyncedRecords, setUserPinInNeon } from '../services/syncService';
import type {
  BillingFrequency,
  BillingUnit,
  DatabaseBackupPayload,
  MealType,
} from '../types/domain';
import { formatCurrency, todayIso } from '../utils/dateUtils';
import { downloadTextFile } from '../utils/exportUtils';

export function SetupPage() {
  const {
    currentUser,
    settings,
    lang,
    t,
    neonHealth,
    cloudSession,
    isSyncing,
    lastSyncedAt,
    syncError,
    syncNow,
  } = useApp();
  const isAdmin = currentUser.role === 'admin';
  const isMember = currentUser.role === 'member';
  const [unsyncedCount, setUnsyncedCount] = useState(0);
  const [newPin, setNewPin] = useState('');
  const [pinMsg, setPinMsg] = useState('');

  useEffect(() => {
    countUnsyncedRecords().then(setUnsyncedCount);
  }, [lastSyncedAt, isSyncing]);

  const rooms = useLiveQuery(() => db.rooms.toArray(), []) ?? [];
  const pricingRules = useLiveQuery(() => db.pricingRules.toArray(), []) ?? [];
  const subscriptions = useLiveQuery(() => db.subscriptions.toArray(), []) ?? [];
  const schedules = useLiveQuery(() => db.recurringSchedules.toArray(), []) ?? [];
  const roomMap = new Map(rooms.map((r) => [r.id, r]));

  // Settings form
  const [bizName, setBizName] = useState(settings.businessName);
  const [upiId, setUpiId] = useState(settings.upiId);
  const [billingUnit, setBillingUnit] = useState<BillingUnit>(settings.billingUnit);
  const [weekStartDay, setWeekStartDay] = useState<number>(settings.weekStartDay);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState('');

  // Pricing form
  const [priceScope, setPriceScope] = useState<'global' | 'room'>('global');
  const [priceRoomId, setPriceRoomId] = useState('');
  const [priceMealType, setPriceMealType] = useState<MealType>('lunch');
  const [priceValue, setPriceValue] = useState<number>(70);
  const [priceEffectiveFrom, setPriceEffectiveFrom] = useState(todayIso());

  // Subscription form
  const [subRoomId, setSubRoomId] = useState('');
  const [subName, setSubName] = useState('Monthly Tiffin Plan');
  const [subMeals, setSubMeals] = useState<MealType[]>(['lunch', 'dinner']);
  const [subAmount, setSubAmount] = useState(3600);
  const [subFreq, setSubFreq] = useState<BillingFrequency>('monthly');
  const [subStart, setSubStart] = useState(todayIso());
  const [subEnd, setSubEnd] = useState(todayIso());

  // Schedule form
  const [schRoomId, setSchRoomId] = useState('');
  const [schMeal, setSchMeal] = useState<MealType>('lunch');
  const [schPattern, setSchPattern] = useState<'daily' | 'weekdays' | 'custom_dates'>('weekdays');
  const [schWeekdays, setSchWeekdays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [schQty, setSchQty] = useState(4);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [backupMsg, setBackupMsg] = useState('');

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await tiffinRepository.updateSettings({
      businessName: bizName,
      upiId,
      billingUnit,
      weekStartDay,
    });
    setSettingsSavedMsg('Settings saved locally in IndexedDB.');
    setTimeout(() => setSettingsSavedMsg(''), 2500);
  };

  const toggleMealActive = async (meal: MealType) => {
    const exists = settings.activeMealTypes.includes(meal);
    const next = exists
      ? settings.activeMealTypes.filter((m) => m !== meal)
      : [...settings.activeMealTypes, meal];
    if (next.length === 0) return;
    await tiffinRepository.updateSettings({ activeMealTypes: next });
  };

  const handleAddPriceRule = async (e: React.FormEvent) => {
    e.preventDefault();
    await tiffinRepository.savePricingRule({
      scope: priceScope,
      roomId: priceScope === 'room' ? priceRoomId || rooms[0]?.id : undefined,
      mealType: priceMealType,
      price: Number(priceValue),
      effectiveFrom: priceEffectiveFrom,
    });
  };

  const handleAddSub = async (e: React.FormEvent) => {
    e.preventDefault();
    const rId = subRoomId || rooms[0]?.id;
    if (!rId || subMeals.length === 0) return;
    await tiffinRepository.createSubscription({
      roomId: rId,
      planName: subName,
      mealTypes: subMeals,
      amount: Number(subAmount),
      frequency: subFreq,
      startDate: subStart,
      endDate: subEnd,
    });
  };

  const handleAddSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const rId = isAdmin ? schRoomId || rooms[0]?.id : currentUser.roomId;
    if (!rId) return;
    await tiffinRepository.createSchedule({
      roomId: rId,
      mealType: schMeal,
      pattern: schPattern,
      weekdays: schPattern === 'daily' ? [0, 1, 2, 3, 4, 5, 6] : schWeekdays,
      customDates: [],
      startDate: todayIso(),
      defaultQuantity: Number(schQty),
      memberAllocations: [],
    });
  };

  const handleExportBackup = async () => {
    const payload = await tiffinRepository.exportBackupJson();
    downloadTextFile(
      `tiffin-backup-${todayIso()}.json`,
      JSON.stringify(payload, null, 2),
      'application/json'
    );
    setBackupMsg('JSON backup downloaded (ready for Phase 2 Postgres import).');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as DatabaseBackupPayload;
      await tiffinRepository.importBackupJson(parsed);
      setBackupMsg('Backup restored cleanly.');
    } catch (err) {
      setBackupMsg(err instanceof Error ? err.message : 'Failed to import JSON.');
    }
  };

  return (
    <div className="space-y-5">
      <h2 className="text-lg font-bold text-slate-800">{t.setup.title}</h2>

      {/* Admin Kitchen Settings */}
      {isAdmin && (
        <form
          onSubmit={handleSaveSettings}
          className="soft-card stagger-card p-4 sm:p-5 space-y-3"
        >
          <h3 className="text-sm font-bold text-slate-800">{t.setup.businessSettings}</h3>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t.setup.businessName}
              </label>
              <input
                value={bizName}
                onChange={(e) => setBizName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t.setup.upiId}
              </label>
              <input
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t.setup.billingUnit}
              </label>
              <select
                value={billingUnit}
                onChange={(e) => setBillingUnit(e.target.value as BillingUnit)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="thali">Thali</option>
                <option value="serving">Serving</option>
                <option value="bhakri">Bhakri</option>
                <option value="plate">Plate</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t.setup.weekStartDay}
              </label>
              <select
                value={weekStartDay}
                onChange={(e) => setWeekStartDay(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {WEEKDAY_NAMES[lang].map((name, idx) => (
                  <option key={name} value={idx}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <span className="text-xs font-semibold text-slate-600">Active Meal Types:</span>
            {(['breakfast', 'lunch', 'dinner'] as MealType[]).map((meal) => {
              const active = settings.activeMealTypes.includes(meal);
              return (
                <button
                  key={meal}
                  type="button"
                  onClick={() => toggleMealActive(meal)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                    active
                      ? 'bg-[#3B5E3C] text-white border-[#3B5E3C]'
                      : 'bg-slate-50 text-slate-600 border-slate-300'
                  }`}
                >
                  {mealLabel(meal, lang)}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              className="px-4 py-2 rounded-full glass-btn-dark text-xs font-semibold"
            >
              {t.common.save}
            </button>
            {settingsSavedMsg && (
              <span className="text-xs text-emerald-700 font-medium">{settingsSavedMsg}</span>
            )}
          </div>
        </form>
      )}

      {/* Pricing Rules (Admin edits; Customers can view) */}
      <section className="soft-card stagger-card p-4 sm:p-5 space-y-3">
        <h3 className="text-sm font-bold text-[#191B18] flex items-center gap-2">
          <IndianRupee className="w-4 h-4 text-[#3B5E3C]" />
          {t.setup.pricingRules}
        </h3>

        {isAdmin && (
          <form onSubmit={handleAddPriceRule} className="grid sm:grid-cols-5 gap-2">
            <select
              value={priceScope}
              onChange={(e) => setPriceScope(e.target.value as 'global' | 'room')}
              className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs bg-white"
            >
              <option value="global">Global Default</option>
              <option value="room">Room Override</option>
            </select>
            {priceScope === 'room' && (
              <select
                value={priceRoomId || rooms[0]?.id || ''}
                onChange={(e) => setPriceRoomId(e.target.value)}
                className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs bg-white"
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            )}
            <select
              value={priceMealType}
              onChange={(e) => setPriceMealType(e.target.value as MealType)}
              className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs bg-white"
            >
              <option value="breakfast">Breakfast</option>
              <option value="lunch">Lunch</option>
              <option value="dinner">Dinner</option>
            </select>
            <input
              type="number"
              min={1}
              value={priceValue}
              onChange={(e) => setPriceValue(Number(e.target.value))}
              className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs"
              placeholder="Price (₹)"
            />
            <div className="flex gap-1.5">
              <input
                type="date"
                value={priceEffectiveFrom}
                onChange={(e) => setPriceEffectiveFrom(e.target.value)}
                className="flex-1 rounded-xl border border-slate-300 px-2 py-2 text-xs"
              />
              <button
                type="submit"
                className="px-3 py-2 rounded-full glass-btn-sage text-xs font-semibold"
              >
                {t.common.add}
              </button>
            </div>
          </form>
        )}

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {pricingRules.map((rule) => (
            <div
              key={rule.id}
              className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${
                rule.isActive
                  ? 'bg-slate-50 border-slate-200'
                  : 'bg-slate-100 border-slate-200 opacity-60'
              }`}
            >
              <div>
                <p className="font-semibold text-slate-800">
                  {rule.scope === 'global'
                    ? 'Global Default'
                    : roomMap.get(rule.roomId ?? '')?.name}{' '}
                  • {mealLabel(rule.mealType, lang)}
                </p>
                <p className="text-slate-500">
                  {formatCurrency(rule.price)} • From {rule.effectiveFrom}
                </p>
              </div>
              {isAdmin && (
                <button
                  onClick={() => tiffinRepository.togglePricingRule(rule.id, !rule.isActive)}
                  className="text-[11px] font-semibold text-orange-600 hover:underline"
                >
                  {rule.isActive ? 'Disable' : 'Enable'}
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Fixed Subscriptions */}
      {!isMember && (
        <section className="soft-card stagger-card p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <Repeat className="w-4 h-4 text-emerald-600" />
            {t.setup.subscriptions}
          </h3>

          {isAdmin && (
            <form onSubmit={handleAddSub} className="grid sm:grid-cols-3 gap-2.5 text-xs">
              <select
                value={subRoomId || rooms[0]?.id || ''}
                onChange={(e) => setSubRoomId(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 bg-white"
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <input
                value={subName}
                onChange={(e) => setSubName(e.target.value)}
                placeholder="Plan Name"
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
              <input
                type="number"
                value={subAmount}
                onChange={(e) => setSubAmount(Number(e.target.value))}
                placeholder="Plan Amount (₹)"
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
              <select
                value={subFreq}
                onChange={(e) => setSubFreq(e.target.value as BillingFrequency)}
                className="rounded-xl border border-slate-300 px-3 py-2 bg-white"
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
              <input
                type="date"
                value={subStart}
                onChange={(e) => setSubStart(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
              <input
                type="date"
                value={subEnd}
                onChange={(e) => setSubEnd(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
              <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {(['breakfast', 'lunch', 'dinner'] as MealType[]).map((m) => (
                    <label key={m} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={subMeals.includes(m)}
                        onChange={() =>
                          setSubMeals((prev) =>
                            prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]
                          )
                        }
                      />
                      {mealLabel(m, lang)}
                    </label>
                  ))}
                </div>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-emerald-600 text-white font-semibold"
                >
                  Add Subscription
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2">
            {subscriptions
              .filter((s) => isAdmin || s.roomId === currentUser.roomId)
              .map((s) => (
                <div
                  key={s.id}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-800">
                      {roomMap.get(s.roomId)?.name} • {s.planName} ({formatCurrency(s.amount)} /{' '}
                      {s.frequency})
                    </p>
                    <p className="text-slate-500">
                      Meals: {s.mealTypes.join(', ')} • {s.startDate} to {s.endDate}
                    </p>
                  </div>
                  {isAdmin && (
                    <button
                      onClick={() => tiffinRepository.toggleSubscription(s.id, !s.isActive)}
                      className="text-orange-600 font-semibold hover:underline"
                    >
                      {s.isActive ? 'Pause' : 'Activate'}
                    </button>
                  )}
                </div>
              ))}
          </div>
        </section>
      )}

      {/* Recurring Schedules */}
      {!isMember && (
        <section className="soft-card stagger-card p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-amber-600" />
            {t.setup.schedules}
          </h3>
          <form onSubmit={handleAddSchedule} className="grid sm:grid-cols-4 gap-2 text-xs">
            {isAdmin && (
              <select
                value={schRoomId || rooms[0]?.id || ''}
                onChange={(e) => setSchRoomId(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 bg-white"
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            )}
            <select
              value={schMeal}
              onChange={(e) => setSchMeal(e.target.value as MealType)}
              className="rounded-xl border border-slate-300 px-3 py-2 bg-white"
            >
              <option value="breakfast">Breakfast</option>
              <option value="lunch">Lunch</option>
              <option value="dinner">Dinner</option>
            </select>
            <select
              value={schPattern}
              onChange={(e) =>
                setSchPattern(e.target.value as 'daily' | 'weekdays' | 'custom_dates')
              }
              className="rounded-xl border border-slate-300 px-3 py-2 bg-white"
            >
              <option value="daily">Daily</option>
              <option value="weekdays">Selected Weekdays</option>
            </select>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                value={schQty}
                onChange={(e) => setSchQty(Number(e.target.value))}
                className="w-20 rounded-xl border border-slate-300 px-2.5 py-2"
                placeholder="Qty"
              />
              <button
                type="submit"
                className="flex-1 rounded-xl bg-amber-600 text-white font-semibold px-3 py-2"
              >
                Add Schedule
              </button>
            </div>
            {schPattern === 'weekdays' && (
              <div className="sm:col-span-4 flex flex-wrap gap-1.5 pt-1">
                {WEEKDAY_NAMES[lang].map((label, idx) => {
                  const selected = schWeekdays.includes(idx);
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() =>
                        setSchWeekdays((prev) =>
                          prev.includes(idx) ? prev.filter((d) => d !== idx) : [...prev, idx]
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg border font-medium ${
                        selected
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-slate-50 text-slate-600 border-slate-300'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}
          </form>

          <div className="space-y-2">
            {schedules
              .filter((s) => isAdmin || s.roomId === currentUser.roomId)
              .map((s) => (
                <div
                  key={s.id}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-800">
                      {roomMap.get(s.roomId)?.name} • {mealLabel(s.mealType, lang)} ({s.defaultQuantity}{' '}
                      {settings.billingUnit})
                    </p>
                    <p className="text-slate-500">
                      {s.pattern === 'daily'
                        ? 'Every day'
                        : `Days: ${s.weekdays.map((d) => WEEKDAY_NAMES[lang][d]).join(', ')}`}
                    </p>
                  </div>
                  <button
                    onClick={() => tiffinRepository.toggleSchedule(s.id, !s.isActive)}
                    className="text-orange-600 font-semibold hover:underline"
                  >
                    {s.isActive ? 'Pause' : 'Activate'}
                  </button>
                </div>
              ))}
          </div>
        </section>
      )}

      {/* Neon PostgreSQL Cloud Sync & Security */}
      <section className="soft-card stagger-card p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-[#3B5E3C]" />
            <h3 className="text-sm font-bold text-[#191B18]">
              Neon PostgreSQL Sync &amp; Multi-Phone Access
            </h3>
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
              neonHealth.databaseConnected
                ? 'bg-[#E9F3EA] text-[#2E4F32] border-[#C6DEC8]'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            {neonHealth.databaseConnected ? 'Neon Postgres Connected' : 'Local IndexedDB Mode'}
          </span>
        </div>

        <p className="text-xs text-[#5E6E60]">
          {neonHealth.databaseConnected
            ? `Signed in as ${cloudSession ? `${cloudSession.user.name} (${cloudSession.user.role})` : 'Guest (Sign in from header to sync)'} • Pending local changes: ${unsyncedCount}`
            : 'Add DATABASE_URL (your Neon Postgres URL) and AUTH_SECRET in Netlify Environment Variables to sync across Aunty and Room phones. Schema is in db/schema.sql and auto-initializes on first API call.'}
        </p>

        {lastSyncedAt && (
          <p className="text-[11px] text-[#3B5E3C] font-medium">
            Last synced: {new Date(lastSyncedAt).toLocaleString()}
          </p>
        )}
        {syncError && <p className="text-xs text-rose-600 font-semibold">{syncError}</p>}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {neonHealth.databaseConnected && cloudSession && (
            <button
              type="button"
              onClick={() => syncNow()}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full glass-btn-sage text-xs font-semibold disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Syncing...' : 'Sync Now'}
            </button>
          )}

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPinMsg('');
              try {
                if (neonHealth.databaseConnected && cloudSession) {
                  await setUserPinInNeon(newPin);
                  setPinMsg('PIN updated in Neon Postgres.');
                } else {
                  const pins = JSON.parse(localStorage.getItem('tiffin_local_pins_v1') || '{}') as Record<string, string>;
                  pins[currentUser.id] = newPin.trim();
                  localStorage.setItem('tiffin_local_pins_v1', JSON.stringify(pins));
                  setPinMsg('PIN updated locally.');
                }
                setNewPin('');
              } catch (err) {
                setPinMsg(err instanceof Error ? err.message : 'Unable to update PIN');
              }
            }}
            className="flex items-center gap-1.5"
          >
            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-[#7D8C7F] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                inputMode="numeric"
                minLength={4}
                required
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="New PIN (min 4)"
                className="rounded-full border border-[#DCE6DD] pl-8 pr-3 py-1.5 text-xs w-36"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-full glass-btn-dark text-xs font-semibold"
            >
              Update PIN
            </button>
          </form>
          {pinMsg && <span className="text-xs text-[#3B5E3C] font-medium">{pinMsg}</span>}
        </div>
      </section>

      {/* Phase 1 Backup & Migration Export */}
      <section className="soft-card stagger-card p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-indigo-600" />
          <h3 className="text-sm font-bold text-slate-800">{t.setup.backupRestore}</h3>
        </div>
        <p className="text-xs text-slate-600">
          All records are stored locally in IndexedDB with UUID primary keys and timestamps for
          seamless Phase 2 migration to PostgreSQL (Neon / Supabase). Export JSON regularly as a
          backup.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
          >
            <Download className="w-3.5 h-3.5" /> {t.common.exportJson}
          </button>
          {isAdmin && (
            <>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Upload className="w-3.5 h-3.5" /> {t.common.importJson}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleImportBackup}
                className="hidden"
              />
              <button
                onClick={async () => {
                  await clearAllDataFresh();
                  localStorage.removeItem('tiffin_active_user_id');
                  setBackupMsg('All data cleared. App started fresh with default settings.');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Clear All Data (Start Fresh)
              </button>
              <button
                onClick={async () => {
                  await resetAndSeedDemoData();
                  setBackupMsg('Sample demo data loaded.');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#DCE6DD] bg-[#F4F8F4] text-[#3B5E3C] text-xs font-semibold hover:bg-[#E7F0E8]"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Load Sample Demo Data
              </button>
            </>
          )}
        </div>
        {backupMsg && <p className="text-xs text-emerald-700 font-medium">{backupMsg}</p>}
      </section>
    </div>
  );
}
