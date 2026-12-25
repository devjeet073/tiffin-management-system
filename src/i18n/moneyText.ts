import type { RoomMoney } from '../repositories/moneySheet';
import { formatCurrency } from '../utils/dateUtils';
import type { getT } from './translations';

type Texts = ReturnType<typeof getT>;

/** The small line that explains the large amount: "Bill ₹150 · New meals ₹300" */
export function owedParts(money: RoomMoney, t: Texts): string {
  const balance = money.room.outstandingBalance;
  return [
    balance > 0 && `${t.simple.bill} ${formatCurrency(balance)}`,
    balance < 0 && `${t.simple.inAdvance} ${formatCurrency(-balance)}`,
    money.newMeals > 0 && `${t.simple.newMeals} ${formatCurrency(money.newMeals)}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** "₹450 owes", "Paid up" or "₹400 in advance" as plain text */
export function owedText(owed: number, t: Texts): string {
  if (owed === 0) return t.simple.paidUp;
  return `${owed > 0 ? t.simple.owes : t.simple.inAdvance} ${formatCurrency(Math.abs(owed))}`;
}
