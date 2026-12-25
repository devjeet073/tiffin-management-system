import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BellRing,
  Check,
  Download,
  FileText,
  IndianRupee,
  MessageCircle,
  Printer,
  Wallet,
  X,
} from 'lucide-react';
import { BillShareSheet } from '../components/BillShare';
import { StatusBadge } from '../components/StatusBadge';
import { Switch } from '../components/Switch';
import { useApp } from '../context/useApp';
import { db } from '../db/database';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import { canSendBill } from '../repositories/billReceipt';
import { tiffinRepository } from '../repositories/tiffinRepository';
import type {
  BalanceAction,
  Bill,
  BillingFrequency,
  PaymentMethod,
} from '../types/domain';
import {
  formatCurrency,
  formatDisplayDate,
  getCurrentBillingPeriod,
  todayIso,
} from '../utils/dateUtils';
import { exportRowsToCsv } from '../utils/exportUtils';

/** Part of a bill closed without a payment: carried to a newer bill, credited or waived. */
function closedWithoutPayment(bill: Bill): number {
  return Math.max(0, bill.totalPayable - bill.paidAmount - bill.remainingBalance);
}

export function BillingPage({ startRoomId = '' }: { startRoomId?: string }) {
  const { currentUser, settings, lang, t } = useApp();
  const isAdmin = currentUser.role === 'admin';
  const isMember = currentUser.role === 'member';

  const rooms = useLiveQuery(() => db.rooms.toArray(), []) ?? [];
  const bills =
    useLiveQuery(
      () =>
        db.bills
          .toArray()
          .then((rows) => rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
      []
    ) ?? [];
  const payments =
    useLiveQuery(
      () =>
        db.payments
          .toArray()
          .then((rows) => rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
      []
    ) ?? [];
  const adjustments =
    useLiveQuery(
      () =>
        db.balanceAdjustments
          .toArray()
          .then((rows) => rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
      []
    ) ?? [];

  const roomMap = new Map(rooms.map((r) => [r.id, r]));

  // Bill generator state
  const [billRoomId, setBillRoomId] = useState(startRoomId);
  const [frequency, setFrequency] = useState<BillingFrequency>('weekly');
  const [periodStart, setPeriodStart] = useState(
    () => getCurrentBillingPeriod('weekly', settings.weekStartDay).periodStart
  );
  const [periodEnd, setPeriodEnd] = useState(
    () => getCurrentBillingPeriod('weekly', settings.weekStartDay).periodEnd
  );
  const [includeOutstanding, setIncludeOutstanding] = useState(true);
  const [discountAdj, setDiscountAdj] = useState(0);
  const [adjNotes, setAdjNotes] = useState('');
  const [finalizeNow, setFinalizeNow] = useState(true);

  // Payment form state
  const [payRoomId, setPayRoomId] = useState('');
  const [payBillId, setPayBillId] = useState('');
  const [payAmount, setPayAmount] = useState<number>(500);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('upi');
  const [payDate, setPayDate] = useState(todayIso());
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Balance adjustment modal
  const [adjRoomId, setAdjRoomId] = useState<string | null>(null);
  const [adjAction, setAdjAction] = useState<BalanceAction>('waiver');
  const [adjAmount, setAdjAmount] = useState<number>(0);
  const [adjReason, setAdjReason] = useState('');

  const [billError, setBillError] = useState('');
  const [payError, setPayError] = useState('');
  const [adjError, setAdjError] = useState('');
  const balanceLabel = (balance: number) =>
    `${balance < 0 ? t.billing.credit : t.billing.due}: ${formatCurrency(Math.abs(balance))}`;

  const [sendBillId, setSendBillId] = useState<string | null>(null);

  // Printable bill preview
  const [printBill, setPrintBill] = useState<Bill | null>(null);

  useModalBackHandler(Boolean(adjRoomId), () => setAdjRoomId(null));

  const effectiveBillRoomId = billRoomId || rooms[0]?.id || '';
  const effectivePayRoomId = isAdmin
    ? payRoomId || rooms[0]?.id || ''
    : currentUser.roomId ?? '';

  const visibleBills = isAdmin
    ? bills
    : bills.filter((b) => b.roomId === currentUser.roomId);

  const visiblePayments = isAdmin
    ? payments
    : payments.filter((p) => p.roomId === currentUser.roomId);

  const visibleAdjustments = isAdmin
    ? adjustments
    : adjustments.filter((a) => a.roomId === currentUser.roomId);

  const handleGenerateBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveBillRoomId) return;
    setBillError('');
    try {
      await tiffinRepository.generateBill(
        {
          roomId: effectiveBillRoomId,
          frequency,
          periodStart,
          periodEnd,
          includePreviousOutstanding: includeOutstanding,
          discountOrAdjustment: Number(discountAdj) || 0,
          adjustmentNotes: adjNotes,
          finalizeImmediately: finalizeNow,
        },
        currentUser
      );
    } catch (err) {
      setBillError(err instanceof Error ? err.message : 'Unable to save');
      return;
    }
    setDiscountAdj(0);
    setAdjNotes('');
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectivePayRoomId || payAmount <= 0) return;

    setPayError('');
    try {
      await tiffinRepository.recordPayment(
        {
          roomId: effectivePayRoomId,
          billId: payBillId || undefined,
          amount: Number(payAmount),
          method: payMethod,
          paymentDate: payDate,
          transactionRef: payRef,
          notes: payNotes,
        },
        currentUser
      );
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Unable to save');
      return;
    }
    setPayRef('');
    setPayNotes('');
    setPayBillId('');
  };

  const handleSaveBalanceAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjRoomId || !adjReason.trim()) return;
    setAdjError('');
    try {
      await tiffinRepository.applyBalanceAdjustment(
        {
          roomId: adjRoomId,
          action: adjAction,
          amount: Number(adjAmount),
          reason: adjReason,
        },
        currentUser
      );
    } catch (err) {
      setAdjError(err instanceof Error ? err.message : 'Unable to save');
      return;
    }
    setAdjRoomId(null);
    setAdjAmount(0);
    setAdjReason('');
  };

  const handleExportAccounting = () => {
    exportRowsToCsv(
      `tiffin-bills-accounting-${todayIso()}.csv`,
      [
        'Bill No',
        'Room',
        'Cycle',
        'Period Start',
        'Period End',
        'Consumption',
        'Subscription',
        'Prev Outstanding',
        'Adjustment',
        'Total Payable',
        'Paid',
        'Credited / Carried',
        'Remaining',
        'Status',
      ],
      visibleBills.map((b) => [
        b.billNumber,
        roomMap.get(b.roomId)?.name ?? '',
        b.frequency,
        b.periodStart,
        b.periodEnd,
        b.consumptionAmount,
        b.subscriptionAmount,
        b.previousOutstanding,
        b.discountOrAdjustment,
        b.totalPayable,
        b.paidAmount,
        closedWithoutPayment(b),
        b.remainingBalance,
        b.status,
      ])
    );
  };

  const handlePrintBill = (bill: Bill) => {
    setPrintBill(bill);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const roomBillsForPayment = bills.filter(
    (b) => b.roomId === effectivePayRoomId && b.status !== 'draft' && b.remainingBalance > 0
  );

  return (
    <div className="space-y-5">
      {sendBillId && <BillShareSheet billId={sendBillId} onClose={() => setSendBillId(null)} />}

      {/* Printable Invoice Overlay */}
      {printBill && (
        <div className="bg-white rounded-2xl p-6 border-2 border-slate-800 shadow-lg print:border-0 print:shadow-none">
          <div className="flex items-start justify-between border-b border-slate-300 pb-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900">{settings.businessName}</h2>
              <p className="text-xs text-slate-600">
                {settings.adminName} • {settings.adminPhone} • UPI: {settings.upiId}
              </p>
            </div>
            <div className="text-right">
              <p className="font-bold text-slate-900">Bill #{printBill.billNumber}</p>
              <p className="text-xs text-slate-600">
                {roomMap.get(printBill.roomId)?.name} ({roomMap.get(printBill.roomId)?.primaryCustomerName})
              </p>
              <p className="text-xs text-slate-600">
                {formatDisplayDate(printBill.periodStart, lang)} –{' '}
                {formatDisplayDate(printBill.periodEnd, lang)}
              </p>
            </div>
          </div>

          <table className="w-full text-sm mt-4 border-collapse">
            <thead>
              <tr className="border-b border-slate-300 text-left text-xs text-slate-600">
                <th className="py-2">Description</th>
                <th className="py-2 text-right">Qty</th>
                <th className="py-2 text-right">Rate</th>
                <th className="py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {printBill.lineItems.map((item) => (
                <tr key={item.id} className="border-b border-slate-100">
                  <td className="py-2">{item.description}</td>
                  <td className="py-2 text-right">{item.quantity}</td>
                  <td className="py-2 text-right">{formatCurrency(item.unitPrice)}</td>
                  <td className="py-2 text-right font-medium">{formatCurrency(item.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-4 space-y-1 text-sm max-w-xs ml-auto">
            <div className="flex justify-between">
              <span className="text-slate-600">{t.billing.prevOutstanding}</span>
              <span>{formatCurrency(printBill.previousOutstanding)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">{t.billing.adjustment}</span>
              <span>{formatCurrency(printBill.discountOrAdjustment)}</span>
            </div>
            <div className="flex justify-between font-bold text-base border-t border-slate-300 pt-1.5">
              <span>{t.billing.totalPayable}</span>
              <span>{formatCurrency(printBill.totalPayable)}</span>
            </div>
            <div className="flex justify-between text-emerald-700">
              <span>{t.billing.paidAmount}</span>
              <span>{formatCurrency(printBill.paidAmount)}</span>
            </div>
            {closedWithoutPayment(printBill) > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>
                  {printBill.status === 'carried_forward'
                    ? t.billing.carriedAmount
                    : t.billing.adjustedAmount}
                </span>
                <span>{formatCurrency(closedWithoutPayment(printBill))}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-rose-700">
              <span>{t.billing.remaining}</span>
              <span>{formatCurrency(printBill.remainingBalance)}</span>
            </div>
          </div>

          <div className="mt-4 flex justify-end gap-2 print:hidden">
            <button
              onClick={() => window.print()}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold"
            >
              Print / Save PDF
            </button>
            <button
              onClick={() => setPrintBill(null)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold"
            >
              Close Preview
            </button>
          </div>
        </div>
      )}

      {/* Admin: Generate Weekly / Monthly Bill */}
      {isAdmin && (
        <form
          onSubmit={handleGenerateBill}
          className="soft-card stagger-card p-4 sm:p-5 space-y-3 print:hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#3A2116] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#A8431F]" />
              {t.billing.generateBill}
            </h2>
            <button
              type="button"
              onClick={handleExportAccounting}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full glass-btn-light text-xs font-semibold text-[#A8431F]"
            >
              <Download className="w-3.5 h-3.5" />
              {t.common.exportExcel}
            </button>
          </div>

          <div className="grid sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t.common.room}
              </label>
              <select
                value={effectiveBillRoomId}
                onChange={(e) => setBillRoomId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {rooms.length === 0 && <option value="">No rooms added yet</option>}
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({balanceLabel(r.outstandingBalance)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t.billing.frequency}
              </label>
              <select
                value={frequency}
                onChange={(e) => {
                  const nextFreq = e.target.value as BillingFrequency;
                  setFrequency(nextFreq);
                  const { periodStart: s, periodEnd: end } = getCurrentBillingPeriod(
                    nextFreq,
                    settings.weekStartDay
                  );
                  setPeriodStart(s);
                  setPeriodEnd(end);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="weekly">{t.billing.weekly}</option>
                <option value="monthly">{t.billing.monthly}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t.billing.periodStart}
              </label>
              <input
                type="date"
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t.billing.periodEnd}
              </label>
              <input
                type="date"
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-3 items-center">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t.billing.discountAdj}
              </label>
              <input
                type="number"
                value={discountAdj}
                onChange={(e) => setDiscountAdj(Number(e.target.value))}
                placeholder="-50 for ₹50 discount"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Adjustment Note
              </label>
              <input
                type="text"
                value={adjNotes}
                onChange={(e) => setAdjNotes(e.target.value)}
                placeholder="Optional note"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="soft-card divide-y divide-line overflow-hidden">
              <Switch isOn={includeOutstanding} onChange={setIncludeOutstanding}>
                {t.billing.includeOutstanding}
              </Switch>
              <Switch isOn={finalizeNow} onChange={setFinalizeNow}>
                {t.billing.finalizeNow}
              </Switch>
            </div>
          </div>

          {billError && <p className="text-xs text-rose-600 font-semibold">{billError}</p>}
          <button
            type="submit"
            disabled={!effectiveBillRoomId}
            className="px-5 py-2 rounded-full glass-btn-dark text-sm font-semibold disabled:opacity-40"
          >
            {t.billing.generateBill}
          </button>
        </form>
      )}

      {/* Room Outstanding & Quick Actions (Admin) */}
      {isAdmin && (
        <section className="soft-card stagger-card p-4 space-y-3 print:hidden">
          <h3 className="text-sm font-bold text-slate-800">Room Balances & Adjustments</h3>
          <div className="grid sm:grid-cols-3 gap-2.5">
            {rooms.map((r) => (
              <div
                key={r.id}
                className="p-3 rounded-2xl glass-subcard space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-slate-800">{r.name}</span>
                  <span
                    className={`font-bold text-sm ${
                      r.outstandingBalance > 0 ? 'text-rose-600' : 'text-emerald-600'
                    }`}
                  >
                    {balanceLabel(r.outstandingBalance)}
                  </span>
                </div>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => {
                      setAdjError('');
                      setAdjRoomId(r.id);
                    }}
                    className="flex-1 py-1 px-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    {t.billing.manageBalance}
                  </button>
                  {r.outstandingBalance > 0 && (
                    <button
                      onClick={() => tiffinRepository.sendBalanceReminder(r.id)}
                      className="inline-flex items-center gap-1 py-1 px-2 rounded-lg bg-amber-100 text-amber-800 text-xs font-semibold hover:bg-amber-200"
                    >
                      <BellRing className="w-3 h-3" /> {t.billing.sendReminder}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Bills List */}
      <section className="soft-card stagger-card p-4 sm:p-5 space-y-3 print:hidden">
        <h3 className="text-base font-bold text-slate-800">Bills</h3>
        {visibleBills.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-6">{t.common.noData}</p>
        ) : (
          <div className="space-y-3">
            {visibleBills.map((bill) => {
              const room = roomMap.get(bill.roomId);
              return (
                <div
                  key={bill.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-800">
                          {bill.billNumber} • {room?.name}
                        </span>
                        <StatusBadge status={bill.status} />
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {bill.frequency.toUpperCase()} • {formatDisplayDate(bill.periodStart, lang)} –{' '}
                        {formatDisplayDate(bill.periodEnd, lang)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {isAdmin && bill.status === 'draft' && (
                        <button
                          onClick={() => tiffinRepository.finalizeDraftBill(bill.id, currentUser)}
                          className="px-2.5 py-1 rounded-lg bg-terracotta text-white text-xs font-semibold hover:bg-terracotta-dark"
                        >
                          {t.billing.finalizeBill}
                        </button>
                      )}
                      {isAdmin && canSendBill(bill.status) && (
                        <button
                          onClick={() => setSendBillId(bill.id)}
                          className="inline-flex items-center gap-1 px-3 min-h-11 rounded-full bg-leaf text-white text-sm font-semibold"
                        >
                          <MessageCircle className="w-4 h-4" aria-hidden="true" /> WhatsApp
                        </button>
                      )}
                      <button
                        onClick={() => handlePrintBill(bill)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full glass-btn-light text-xs font-semibold text-[#3A2116]"
                      >
                        <Printer className="w-3.5 h-3.5" /> {t.common.printPdf}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-white p-2.5 rounded-xl border border-slate-200">
                    <div>
                      <span className="text-slate-500 block">{t.billing.consumptionCharge}</span>
                      <strong>{formatCurrency(bill.consumptionAmount)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">{t.billing.prevOutstanding}</span>
                      <strong>{formatCurrency(bill.previousOutstanding)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">{t.billing.totalPayable}</span>
                      <strong className="text-slate-900">{formatCurrency(bill.totalPayable)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">{t.billing.remaining}</span>
                      <strong
                        className={
                          bill.remainingBalance > 0 ? 'text-rose-600' : 'text-emerald-600'
                        }
                      >
                        {formatCurrency(bill.remainingBalance)}
                      </strong>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Payments Form & History */}
      {!isMember && (
        <form
          onSubmit={handleRecordPayment}
          className="soft-card stagger-card p-4 sm:p-5 space-y-3 print:hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <Wallet className="w-4 h-4 text-emerald-600" />
              {isAdmin ? t.billing.recordPayment : t.billing.submitPayment}
            </h3>
            {settings.upiId && (
              <span className="text-xs px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-medium">
                UPI ID: {settings.upiId}
              </span>
            )}
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            {isAdmin && (
              <select
                value={effectivePayRoomId}
                onChange={(e) => {
                  setPayRoomId(e.target.value);
                  setPayBillId('');
                }}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {rooms.length === 0 && <option value="">No rooms added yet</option>}
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({balanceLabel(r.outstandingBalance)})
                  </option>
                ))}
              </select>
            )}

            <select
              value={payBillId}
              onChange={(e) => setPayBillId(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">General / Account Balance</option>
              {roomBillsForPayment.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.billNumber} (Rem: {formatCurrency(b.remainingBalance)})
                </option>
              ))}
            </select>

            <div className="flex items-center gap-2">
              <IndianRupee className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="number"
                min={1}
                required
                value={payAmount}
                onChange={(e) => setPayAmount(Number(e.target.value))}
                placeholder="Amount"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-4 gap-3">
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="upi">{t.billing.upi}</option>
              <option value="cash">{t.billing.cash}</option>
            </select>
            <input
              type="date"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              placeholder={t.billing.upiRef}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              placeholder={t.common.notes}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {payError && <p className="text-xs text-rose-600 font-semibold">{payError}</p>}
          <button
            type="submit"
            disabled={!effectivePayRoomId}
            className="px-5 py-2 rounded-full glass-btn-sage text-sm font-semibold disabled:opacity-40"
          >
            {isAdmin ? t.billing.recordPayment : t.billing.submitPayment}
          </button>
        </form>
      )}

      {/* Payment & Adjustment History */}
      <div className="grid lg:grid-cols-2 gap-4 print:hidden">
        <section className="soft-card stagger-card p-4 space-y-2.5">
          <h3 className="text-sm font-bold text-slate-800">Payment History</h3>
          {visiblePayments.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">{t.common.noData}</p>
          ) : (
            <div className="space-y-2">
              {visiblePayments.map((p) => (
                <div
                  key={p.id}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-800">
                        {formatCurrency(p.amount)} • {p.method.toUpperCase()}
                      </span>
                      <StatusBadge status={p.status} />
                    </div>
                    <p className="text-xs text-slate-500">
                      {roomMap.get(p.roomId)?.name} • {formatDisplayDate(p.paymentDate, lang)}
                      {p.transactionRef ? ` • ${p.transactionRef}` : ''}
                    </p>
                  </div>
                  {isAdmin && p.status === 'pending' && (
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => tiffinRepository.verifyPayment(p.id, 'verified', currentUser)}
                        className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                        title="Verify"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => tiffinRepository.verifyPayment(p.id, 'rejected', currentUser)}
                        className="p-1.5 rounded-lg bg-rose-100 text-rose-700 hover:bg-rose-200"
                        title="Reject"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="soft-card stagger-card p-4 space-y-2.5">
          <h3 className="text-sm font-bold text-[#3A2116]">Balance Adjustments Audit</h3>
          {visibleAdjustments.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">{t.common.noData}</p>
          ) : (
            <div className="space-y-2">
              {visibleAdjustments.map((a) => (
                <div
                  key={a.id}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-semibold text-slate-800">
                    <span>
                      {roomMap.get(a.roomId)?.name} • {a.action.replace(/_/g, ' ')}
                    </span>
                    <span>{formatCurrency(a.amount)}</span>
                  </div>
                  <p className="text-slate-600">{a.reason}</p>
                  <p className="text-slate-400">
                    {formatDisplayDate(a.date, lang)} • By {a.adminName}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Balance Adjustment Modal */}
      {adjRoomId && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setAdjRoomId(null);
          }}
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveBalanceAdjustment}
            className="glass-modal rounded-[24px] max-w-md w-full p-5 space-y-3"
          >
            <h4 className="font-bold text-slate-800">
              {t.billing.manageBalance} — {roomMap.get(adjRoomId)?.name}
            </h4>
            <select
              value={adjAction}
              onChange={(e) => setAdjAction(e.target.value as BalanceAction)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="waiver">Waiver (Reduce balance)</option>
              <option value="settlement">Full / Partial Settlement</option>
              <option value="adjustment">Manual Adjustment (+/-)</option>
              <option value="carry_forward">Carry Forward Note</option>
              <option value="keep_separate">Keep Separate Note</option>
            </select>
            <input
              type="number"
              required
              value={adjAmount}
              onChange={(e) => setAdjAmount(Number(e.target.value))}
              placeholder="Amount (₹)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <textarea
              required
              rows={2}
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Audit reason (required)"
              className="w-full rounded-xl border border-slate-300 p-3 text-sm"
            />
            {adjError && <p className="text-xs text-rose-600 font-semibold">{adjError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjRoomId(null)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold"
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
