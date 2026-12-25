import { useApp } from '../context/useApp';
import type { Payment } from '../types/domain';

/** Whether Masi got a payment */
export function PaymentAnswer({ status }: { status: Payment['status'] }) {
  const { t } = useApp();
  const [color, text] =
    status === 'verified'
      ? ['text-leaf', t.simple.masiGotIt]
      : status === 'rejected'
        ? ['text-rose-800', t.simple.masiDidNotGet]
        : ['text-terracotta-dark', t.simple.masiWillCheck];
  return <span className={`block text-base font-semibold text-right ${color}`}>{text}</span>;
}
