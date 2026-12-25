import { useId, useState } from 'react';
import { useAction } from '../hooks/useAction';
import { owedText } from '../i18n/moneyText';
import type { getT } from '../i18n/translations';
import { parseAmount } from '../repositories/moneySheet';
import { roundMoney } from '../repositories/ledger';
import type { PaymentMethod } from '../types/domain';
import { ActionButton } from './ActionButton';
import { Bi } from './Bi';
import { FailedNotice } from './Notice';

/** Amount, cash or UPI, and one button. Used by Masi and by customers. */
export function PaymentForm({
  owed,
  startMethod,
  withReference = false,
  buttonText,
  onSave,
  onDone,
}: {
  owed: number;
  startMethod: PaymentMethod;
  withReference?: boolean;
  buttonText: (t: ReturnType<typeof getT>) => string;
  onSave: (amount: number, method: PaymentMethod, reference: string) => Promise<unknown>;
  onDone: () => void;
}) {
  const id = useId();
  const { run, isBusy, hasFailed } = useAction();
  const [text, setText] = useState(owed > 0 ? String(owed) : '');
  const [method, setMethod] = useState<PaymentMethod>(startMethod);
  const [reference, setReference] = useState('');
  const amount = parseAmount(text);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (amount) void run(() => onSave(amount, method, reference), onDone);
      }}
      className="space-y-4"
    >
      <div>
        <label htmlFor={`${id}-amount`} className="block text-lg font-semibold mb-1">
          <Bi text={(x) => x.simple.howMuch} />
        </label>
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-bold" aria-hidden="true">
            ₹
          </span>
          <input
            id={`${id}-amount`}
            inputMode="decimal"
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => e.target.select()}
            className="w-full h-16 rounded-2xl glass-input pl-11 pr-4 text-[1.75rem] font-bold tabular-nums"
          />
        </div>
        <div aria-live="polite" className="mt-2 min-h-6 text-base font-semibold">
          {amount !== null && (
            <Bi text={(x) => `${x.simple.afterThis}: ${owedText(roundMoney(owed - amount), x)}`} />
          )}
          {amount === null && text.trim() !== '' && <FailedNotice textKey="amountWrong" />}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {(['cash', 'upi'] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={method === option}
            onClick={() => setMethod(option)}
            className={`min-h-14 rounded-2xl text-lg font-semibold ${
              method === option
                ? 'bg-white border-2 border-terracotta text-terracotta-dark'
                : 'glass-btn-light'
            }`}
          >
            <Bi text={(x) => x.simple[option]} smallClass="text-inherit" />
          </button>
        ))}
      </div>

      {withReference && method === 'upi' && (
        <div>
          <label htmlFor={`${id}-ref`} className="block text-base font-semibold mb-1">
            <Bi text={(x) => x.simple.upiNumber} />
          </label>
          <input
            id={`${id}-ref`}
            autoComplete="off"
            maxLength={60}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            className="w-full h-14 rounded-2xl glass-input px-4 text-lg"
          />
        </div>
      )}

      {hasFailed && <FailedNotice textKey="failedAgain" />}
      <ActionButton isSubmit text={buttonText} disabled={isBusy || amount === null} />
    </form>
  );
}
