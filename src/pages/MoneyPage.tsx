import { useCallback, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, FileText, IndianRupee } from 'lucide-react';
import { ActionButton } from '../components/ActionButton';
import { Bi } from '../components/Bi';
import { BillDetails } from '../components/BillDetails';
import { BillShare } from '../components/BillShare';
import { DoneNotice, FailedNotice, type SimpleTextKey } from '../components/Notice';
import { OwedAmount } from '../components/OwedAmount';
import { OwedSheet } from '../components/OwedSheet';
import { PaymentForm } from '../components/PaymentForm';
import { Sheet } from '../components/Sheet';
import { WhichDaysButton } from '../components/WhichDaysButton';
import { useApp } from '../context/useApp';
import { useAction } from '../hooks/useAction';
import { useToday } from '../hooks/useToday';
import { owedParts } from '../i18n/moneyText';
import type { getT } from '../i18n/translations';
import {
  loadMoney,
  makeBill,
  totalToCollect,
  type BillPreview,
  type RoomMoney,
} from '../repositories/moneySheet';
import { tiffinRepository } from '../repositories/tiffinRepository';
import type { Payment, Room } from '../types/domain';
import { formatCurrency, formatDisplayDate, todayIso } from '../utils/dateUtils';
import { roomPerson } from '../utils/roomUtils';

type Texts = ReturnType<typeof getT>;
type Open =
  | { kind: 'payment'; money: RoomMoney }
  | { kind: 'days'; room: Room }
  // The preview is kept as shown, so new data cannot change the total under Masi's finger
  | { kind: 'bill'; room: Room; bill: BillPreview };

export function MoneyPage({
  onAddRoom,
  onOpenBillForm,
}: {
  onAddRoom: () => void;
  onOpenBillForm: (roomId: string) => void;
}) {
  const today = useToday();
  const rows = useLiveQuery(loadMoney, [today]);
  const [open, setOpen] = useState<Open | null>(null);
  const [done, setDone] = useState<SimpleTextKey | null>(null);
  const hideDone = useCallback(() => setDone(null), []);

  if (!rows) return null;
  const finish = (textKey: SimpleTextKey) => {
    setOpen(null);
    setDone(textKey);
  };

  return (
    <div className="space-y-3">
      {rows.flatMap((money) =>
        money.reported.map((payment) => (
          <ReportedPayment
            key={payment.id}
            room={money.room}
            payment={payment}
            onDone={() => setDone('saved')}
          />
        ))
      )}

      <section className="rounded-[22px] bg-terracotta text-white p-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">
            <Bi text={(x) => x.simple.toCollect} smallClass="text-white" />
          </h1>
          <p className="text-4xl font-bold tabular-nums mt-1">{formatCurrency(totalToCollect(rows))}</p>
        </div>
        <IndianRupee className="w-12 h-12 shrink-0" strokeWidth={1.6} aria-hidden="true" />
      </section>

      {rows.length === 0 && (
        <section className="soft-card p-6 text-center space-y-4">
          <div className="text-lg font-semibold">
            <Bi text={(x) => x.simple.noRooms} />
          </div>
          <ActionButton text={(x) => x.simple.addFirstRoom} onClick={onAddRoom} />
        </section>
      )}

      <ul className="space-y-2.5">
        {rows.map((money) => (
          <RoomCard
            key={money.room.id}
            money={money}
            onWhichDays={() => setOpen({ kind: 'days', room: money.room })}
            onGotMoney={() => setOpen({ kind: 'payment', money })}
            onMakeBill={() => {
              if (money.hasPlan) onOpenBillForm(money.room.id);
              else if (money.bill) setOpen({ kind: 'bill', room: money.room, bill: money.bill });
            }}
          />
        ))}
      </ul>

      {open?.kind === 'payment' && (
        <GotMoneySheet money={open.money} onClose={() => setOpen(null)} onDone={() => finish('saved')} />
      )}
      {open?.kind === 'days' && <OwedSheet room={open.room} onClose={() => setOpen(null)} />}
      {open?.kind === 'bill' && (
        <MakeBillSheet
          room={open.room}
          bill={open.bill}
          onClose={() => setOpen(null)}
        />
      )}
      <DoneNotice textKey={done} onHide={hideDone} />
    </div>
  );
}

function RoomCard({
  money,
  onWhichDays,
  onGotMoney,
  onMakeBill,
}: {
  money: RoomMoney;
  onWhichDays: () => void;
  onGotMoney: () => void;
  onMakeBill: () => void;
}) {
  const { t } = useApp();
  const { room, owed, bill, hasPlan } = money;
  const parts = owedParts(money, t);
  const canBill = Boolean(bill) || (hasPlan && room.isActive);
  return (
    <li className="soft-card p-3 space-y-3">
      <div className="flex items-center gap-3">
        <span
          className={`w-12 h-12 px-1 rounded-2xl flex items-center justify-center text-base font-bold shrink-0 overflow-hidden ${
            owed > 0 ? 'bg-turmeric text-terracotta-dark' : 'bg-leaf-tint text-leaf'
          }`}
        >
          {room.roomNumber}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-semibold leading-tight break-words">
            {roomPerson(room)}
          </span>
          {!room.isActive && (
            <span className="block text-base text-soft-ink leading-tight">{t.simple.closedRoom}</span>
          )}
          {parts && <span className="block text-base text-soft-ink leading-tight">{parts}</span>}
        </span>
        <OwedAmount owed={owed} />
      </div>
      {owed > 0 && <WhichDaysButton onClick={onWhichDays} />}
      <div className={`grid gap-2 ${canBill ? 'grid-cols-2' : ''}`}>
        <ActionButton
          look={owed > 0 ? 'main' : 'light'}
          text={(x) => x.simple.gotMoney}
          onClick={onGotMoney}
        />
        {canBill && (
          <ActionButton
            look="light"
            text={(x) => (bill?.draftId ? x.simple.finishBill : x.simple.makeBill)}
            onClick={onMakeBill}
          />
        )}
      </div>
    </li>
  );
}

function ReportedPayment({
  room,
  payment,
  onDone,
}: {
  room: Room;
  payment: Payment;
  onDone: () => void;
}) {
  const { currentUser, lang } = useApp();
  const { run, isBusy, hasFailed } = useAction();
  const answer = (decision: 'verified' | 'rejected') =>
    void run(() => tiffinRepository.verifyPayment(payment.id, decision, currentUser), onDone);

  return (
    <section className="soft-card border-2! border-terracotta! p-4 space-y-3">
      <div className="text-lg font-bold">
        <Bi
          text={(x) =>
            `${room.roomNumber} · ${roomPerson(room)}: ${x.simple.saysPaid} ${paymentText(payment, x)}`
          }
        />
        <p className="text-base font-normal text-soft-ink">
          {formatDisplayDate(payment.paymentDate, lang)}
          {payment.transactionRef && ` · ${payment.transactionRef}`}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <ActionButton
          text={(x) => x.simple.yesGotIt}
          disabled={isBusy}
          onClick={() => answer('verified')}
        />
        <ActionButton
          look="light"
          text={(x) => x.simple.no}
          disabled={isBusy}
          onClick={() => answer('rejected')}
        />
      </div>
      {hasFailed && <FailedNotice textKey="failedAgain" />}
    </section>
  );
}

function paymentText(payment: Payment, x: Texts): string {
  return `${formatCurrency(payment.amount)} · ${x.simple[payment.method]}`;
}

function GotMoneySheet({
  money,
  onClose,
  onDone,
}: {
  money: RoomMoney;
  onClose: () => void;
  onDone: () => void;
}) {
  const { currentUser } = useApp();
  const { run, isBusy, hasFailed } = useAction();
  // Ask first, so money the customer already reported is not counted twice
  const [isOther, setIsOther] = useState(money.reported.length === 0);
  const { room } = money;

  if (!isOther) {
    return (
      <Sheet title={<Bi text={(x) => x.simple.isItReported} />} onClose={onClose}>
        {money.reported.map((payment) => (
          <ActionButton
            key={payment.id}
            disabled={isBusy}
            text={(x) => `${x.simple.yes}, ${paymentText(payment, x)}`}
            onClick={() =>
              void run(
                () => tiffinRepository.verifyPayment(payment.id, 'verified', currentUser),
                onDone
              )
            }
          />
        ))}
        <ActionButton
          look="light"
          disabled={isBusy}
          text={(x) => x.simple.otherMoney}
          onClick={() => setIsOther(true)}
        />
        {hasFailed && <FailedNotice textKey="failedAgain" />}
      </Sheet>
    );
  }

  return (
    <Sheet
      title={
        <>
          <Bi text={(x) => x.simple.gotMoney} />
          <span className="block text-lg font-semibold">
            {room.roomNumber} · {roomPerson(room)}
          </span>
        </>
      }
      onClose={onClose}
    >
      <PaymentForm
        owed={money.owed}
        startMethod="cash"
        buttonText={(x) => x.simple.save}
        onSave={(amount, method) =>
          tiffinRepository.recordPayment(
            { roomId: room.id, amount, method, paymentDate: todayIso() },
            currentUser
          )
        }
        onDone={onDone}
      />
    </Sheet>
  );
}

function MakeBillSheet({
  room,
  bill,
  onClose,
}: {
  room: Room;
  bill: BillPreview;
  onClose: () => void;
}) {
  const { currentUser } = useApp();
  const { run, isBusy, hasFailed } = useAction();
  const [madeId, setMadeId] = useState<string | null>(null);
  const buttonText = (x: Texts) => (bill.draftId ? x.simple.finishBill : x.simple.makeBill);
  if (madeId) {
    return (
      <Sheet
        title={
          <span className="flex items-center gap-2 text-leaf">
            <CheckCircle2 className="w-7 h-7 shrink-0" aria-hidden="true" />
            <Bi text={(x) => x.simple.billMade} />
          </span>
        }
        onClose={onClose}
      >
        <BillShare billId={madeId} />
      </Sheet>
    );
  }
  return (
    <Sheet
      title={
        <>
          {room.roomNumber} · {roomPerson(room)}
        </>
      }
      onClose={onClose}
    >
      <BillDetails bill={bill} />
      {hasFailed && <FailedNotice textKey="billFailed" />}
      <ActionButton
        text={buttonText}
        disabled={isBusy}
        icon={<FileText className="w-6 h-6 shrink-0" aria-hidden="true" />}
        onClick={() =>
          void run(async () => setMadeId(await makeBill(room.id, bill, currentUser)))
        }
      />
    </Sheet>
  );
}
