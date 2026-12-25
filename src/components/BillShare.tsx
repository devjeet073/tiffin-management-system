import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, MessageCircle } from 'lucide-react';
import { useApp } from '../context/useApp';
import { useAction } from '../hooks/useAction';
import { loadReceipt } from '../repositories/billReceipt';
import { drawBill } from '../utils/billImage';
import { roomPerson } from '../utils/roomUtils';
import { ActionButton } from './ActionButton';
import { Bi } from './Bi';
import { FailedNotice } from './Notice';
import { Sheet } from './Sheet';

/** The bill as a picture, with the button that hands it to WhatsApp */
export function BillShare({ billId }: { billId: string }) {
  const { settings, lang, t } = useApp();
  const { run, isBusy, hasFailed } = useAction();
  const [picture, setPicture] = useState<{ file: File; url: string } | null>(null);
  const [cannotDraw, setCannotDraw] = useState(false);
  const bill = useLiveQuery(() => loadReceipt(billId), [billId]);

  // As text, so a sync that changes nothing visible does not draw it again
  const input = useMemo(
    () =>
      bill
        ? JSON.stringify({
            receipt: bill.receipt,
            customer: `${roomPerson(bill.room)} · ${bill.room.roomNumber}`,
            businessName: settings.businessName,
            upiId: settings.upiId,
            lang,
          })
        : null,
    [bill, settings.businessName, settings.upiId, lang]
  );

  // Drawn before the tap: phones only open the share screen directly from one
  useEffect(() => {
    if (!input) return;
    let isCurrent = true;
    let url = '';
    const data = JSON.parse(input);
    drawBill(data)
      .then((blob) => {
        if (!isCurrent) return;
        const file = new File([blob], `${data.receipt.billNumber}.png`, { type: 'image/png' });
        url = URL.createObjectURL(blob);
        setPicture({ file, url });
      })
      .catch((err) => {
        console.error('Could not draw the bill', err);
        if (isCurrent) setCannotDraw(true);
      });
    return () => {
      isCurrent = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [input]);

  if (cannotDraw) return <FailedNotice textKey="billPictureFailed" />;
  const canShare = Boolean(picture && navigator.canShare?.({ files: [picture.file] }));

  const send = async () => {
    if (!picture) return;
    if (!canShare) {
      const link = document.createElement('a');
      link.href = picture.url;
      link.download = picture.file.name;
      link.click();
      return;
    }
    try {
      await navigator.share({ files: [picture.file] });
    } catch (err) {
      // Closing the share screen is not a failure
      if ((err as Error).name !== 'AbortError') throw err;
    }
  };

  return (
    <>
      {picture ? (
        <img
          src={picture.url}
          alt={`${t.simple.bill} ${picture.file.name}`}
          className="w-full rounded-2xl border border-line"
        />
      ) : (
        <div className="h-80 rounded-2xl bg-turmeric animate-pulse" />
      )}
      <div className="sticky bottom-0 -mx-5 -mb-5 px-5 pt-3 pb-5 bg-cream border-t border-line space-y-2">
        {hasFailed && <FailedNotice textKey="billPictureFailed" />}
        <ActionButton
          look="whatsapp"
          disabled={!picture || isBusy}
          icon={
            canShare || !picture ? (
              <MessageCircle className="w-6 h-6 shrink-0" aria-hidden="true" />
            ) : (
              <Download className="w-6 h-6 shrink-0" aria-hidden="true" />
            )
          }
          text={(x) => (canShare || !picture ? x.simple.sendWhatsapp : x.simple.saveBillPicture)}
          onClick={() => void run(send)}
        />
        <p className="text-base text-soft-ink text-center">
          {canShare || !picture ? t.simple.sendWhatsappHelp : t.simple.saveBillPictureHelp}
        </p>
      </div>
    </>
  );
}

export function BillShareSheet({ billId, onClose }: { billId: string; onClose: () => void }) {
  return (
    <Sheet title={<Bi text={(x) => x.simple.bill} />} onClose={onClose}>
      <BillShare billId={billId} />
    </Sheet>
  );
}
