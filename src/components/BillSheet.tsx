import type { Bill } from '../types/domain';
import { Bi } from './Bi';
import { BillDetails } from './BillDetails';
import { Sheet } from './Sheet';

/** A finished bill, opened from a list */
export function BillSheet({ bill, onClose }: { bill: Bill; onClose: () => void }) {
  return (
    <Sheet
      title={
        <>
          <Bi text={(x) => x.simple.bill} />
          <span className="block text-base font-normal text-soft-ink">{bill.billNumber}</span>
        </>
      }
      onClose={onClose}
    >
      <BillDetails bill={{ ...bill, net: bill.totalPayable }} />
    </Sheet>
  );
}
