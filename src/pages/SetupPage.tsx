import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CalendarClock,
  Cloud,
  Database,
  Download,
  Lock,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/useApp';
import { db } from '../db/database';
import { clearAllDataFresh, resetAndSeedDemoData } from '../db/seed';
import { mealLabel, unitLabel, WEEKDAY_NAMES } from '../i18n/translations';
import { tiffinRepository } from '../repositories/tiffinRepository';
import { countUnsyncedRecords } from '../services/syncService';
import type {
  BillingUnit,
  DatabaseBackupPayload,
  MealType,
} from '../types/domain';
import { todayIso } from '../utils/dateUtils';
import { downloadTextFile } from '../utils/exportUtils';

export type SetupSection = 'prices' | 'schedule' | 'backup';

export function SetupPage({ section }: { section?: SetupSection }) {
  const {
    currentUser,
    settings,
    lang,
    t,
    neonHealth,
    cloudMode,
    changePin,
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

  useEffect(() => {
    if (section) document.getElementById(`setup-${section}`)?.scrollIntoView();
  }, [section]);

  const rooms = useLiveQuery(() => db.rooms.toArray(), []) ?? [];
  const schedules = useLiveQuery(() => db.recurringSchedules.toArray(), []) ?? [];
  const roomMap = new Map(rooms.map((r) => [r.id, r]));

  // Settings form
  const [bizName, setBizName] = useState(settings.businessName);
  const [upiId, setUpiId] = useState(settings.upiId);
  const [billingUnit, setBillingUnit] = useState<BillingUnit>(
    settings.billingUnit === 'tiffin' ? 'tiffin' : 'bhakri'
  );
  const [bhakriPriceInput, setBhakriPriceInput] = useState<string>(
    String(settings.bhakriPrice ?? 25)
  );
  const [tiffinPriceInput, setTiffinPriceInput] = useState<string>(
    String(settings.tiffinPrice ?? 85)
  );
  const [weekStartDay, setWeekStartDay] = useState<number>(settings.weekStartDay);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState('');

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
    const parsedBhakri = Math.max(1, Number(bhakriPriceInput) || 25);
    const parsedTiffin = Math.max(1, Number(tiffinPriceInput) || 85);
    setBhakriPriceInput(String(parsedBhakri));
    setTiffinPriceInput(String(parsedTiffin));
    await tiffinRepository.updateSettings({
      businessName: bizName,
      upiId,
      billingUnit,
      bhakriPrice: parsedBhakri,
      tiffinPrice: parsedTiffin,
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
    e.target.value = '';
    const warning = cloudMode
      ? 'Restore this backup? Records in the file will replace the current versions for everyone. Records added since the backup stay, so check room balances afterwards.'
      : 'Restore this backup? It replaces all data on this device.';
    if (!window.confirm(warning)) return;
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
          id="setup-prices"
          onSubmit={handleSaveSettings}
          className="soft-card stagger-card scroll-mt-32 p-4 sm:p-5 space-y-3"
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
                <option value="bhakri">{unitLabel('bhakri', lang)}</option>
                <option value="tiffin">{unitLabel('tiffin', lang)}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t.setup.bhakriPrice}
              </label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder="25"
                value={bhakriPriceInput}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  setBhakriPriceInput(e.target.value.replace(/[^0-9]/g, ''))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t.setup.tiffinPrice}
              </label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder="85"
                value={tiffinPriceInput}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  setTiffinPriceInput(e.target.value.replace(/[^0-9]/g, ''))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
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
                      ? 'bg-[#A8431F] text-white border-[#A8431F]'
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

      {/* Recurring Schedules */}
      {!isMember && (
        <section id="setup-schedule" className="soft-card stagger-card scroll-mt-32 p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-terracotta" />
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
                className="flex-1 rounded-xl bg-terracotta text-white font-semibold px-3 py-2"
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
                          ? 'bg-terracotta text-white border-terracotta'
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
                    className="text-terracotta font-semibold hover:underline"
                  >
                    {s.isActive ? 'Pause' : 'Activate'}
                  </button>
                </div>
              ))}
          </div>
        </section>
      )}

      {/* Neon PostgreSQL Cloud Sync & Security */}
      <section className="soft-card stagger-card scroll-mt-32 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-[#A8431F]" />
            <h3 className="text-sm font-bold text-[#3A2116]">
              Neon PostgreSQL Sync &amp; Multi-Phone Access
            </h3>
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
              neonHealth.databaseConnected
                ? 'bg-[#FDEBCB] text-[#7A2F14] border-[#F0DFC8]'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            {neonHealth.databaseConnected
              ? 'Neon Postgres Connected'
              : cloudMode
                ? 'Neon Postgres Offline'
                : 'Local IndexedDB Mode'}
          </span>
        </div>

        <p className="text-xs text-[#755B4C]">
          {cloudMode
            ? `Signed in as ${cloudSession ? `${cloudSession.user.name} (${cloudSession.user.role})` : 'Guest (Sign in from header to sync)'} • Pending local changes: ${unsyncedCount}`
            : 'Add DATABASE_URL (your Neon Postgres URL) and AUTH_SECRET in Netlify Environment Variables to sync across Aunty and Room phones. Schema is in db/schema.sql and auto-initializes on first API call.'}
        </p>

        {lastSyncedAt && (
          <p className="text-xs text-[#A8431F] font-medium">
            Last synced: {new Date(lastSyncedAt).toLocaleString()}
          </p>
        )}
        {syncError && <p className="text-xs text-rose-600 font-semibold">{syncError}</p>}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {cloudMode && cloudSession && (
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
                await changePin(newPin);
                setPinMsg('PIN updated.');
                setNewPin('');
              } catch (err) {
                setPinMsg(err instanceof Error ? err.message : 'Unable to update PIN');
              }
            }}
            className="flex items-center gap-1.5"
          >
            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-[#755B4C] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                inputMode="numeric"
                minLength={isAdmin ? 6 : 4}
                required
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder={isAdmin ? "New PIN (6+)" : "New PIN (4+)"}
                className="rounded-full border border-[#F0DFC8] pl-8 pr-3 py-1.5 text-xs w-36"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-full glass-btn-dark text-xs font-semibold"
            >
              Update PIN
            </button>
          </form>
          {pinMsg && <span className="text-xs text-[#A8431F] font-medium">{pinMsg}</span>}
        </div>
      </section>

      {/* Phase 1 Backup & Migration Export */}
      <section id="setup-backup" className="soft-card stagger-card scroll-mt-32 p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-terracotta" />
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-terracotta text-white text-xs font-semibold hover:bg-terracotta-dark"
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
            </>
          )}
          {/* Local-only tools: in cloud mode, demo data would reach every phone */}
          {isAdmin && !cloudMode && (
            <>
              <button
                onClick={async () => {
                  if (!window.confirm('Delete all data on this device? This cannot be undone.')) return;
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
                  if (!window.confirm('Replace all data on this device with sample data?')) return;
                  await resetAndSeedDemoData();
                  setBackupMsg('Sample demo data loaded.');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#F0DFC8] bg-[#FFF8EE] text-[#A8431F] text-xs font-semibold hover:bg-[#FDEBCB]"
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
