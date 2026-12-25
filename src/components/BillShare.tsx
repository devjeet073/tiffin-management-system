import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, MessageCircle } from 'lucide-react';
import { useApp } from '../context/useApp';
import { loadReceipt } from '../repositories/billReceipt';
import { drawBill } from '../utils/billImage';
import { roomPerson } from '../utils/roomUtils';
import { ActionButton } from './ActionButton';
import { Bi } from './Bi';
import { FailedNotice } from './Notice';
import { Sheet } from './Sheet';

const NO_ANSWER_MS = 2500;
const QUICK_MS = 700;

/** The bill as a picture, with the button that hands it to WhatsApp */
export function BillShare({ billId }: { billId: string }) {
  const { settings, lang, t } = useApp();
  const [picture, setPicture] = useState<{ file: File; url: string } | null>(null);
  /** Why the share screen did not open */
  const [problem, setProblem] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [cannotDraw, setCannotDraw] = useState(false);
  const bill = useLiveQuery(() => loadReceipt(billId), [billId]);

  // As text, so a sync that changes nothing visible does not draw it again
  const input = useMemo(
    () =>
      bill
        ? JSON.stringify({
            receipt: bill.receipt,
            // Some rooms have the person's name as their number
            customer: [...new Set([roomPerson(bill.room), bill.room.roomNumber])].join(' · '),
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

  const save = () => {
    if (!picture) return;
    const link = document.createElement('a');
    link.href = picture.url;
    link.download = picture.file.name;
    // Some phones ignore a link that is not on the page
    document.body.append(link);
    link.click();
    link.remove();
    setProblem(null);
    setIsSaved(true);
  };

  // The button stays usable while a share is open: some phones never report that it was closed
  const send = async () => {
    if (!picture) return;
    setProblem(null);
    setIsSaved(false);
    const startedAt = performance.now();
    let hasOpened = false;
    const markOpened = () => {
      hasOpened = true;
    };
    window.addEventListener('blur', markOpened, { once: true });
    document.addEventListener('visibilitychange', markOpened, { once: true });
    const timer = window.setTimeout(() => {
      if (!hasOpened) setProblem('no answer');
    }, NO_ANSWER_MS);
    try {
      await navigator.share({ files: [picture.file] });
      setProblem(null);
    } catch (err) {
      const { name } = err as Error;
      // Nobody closes the share screen this fast: the phone did not open it
      const wasClosed = name === 'AbortError' && performance.now() - startedAt > QUICK_MS;
      if (!wasClosed) console.error('Could not share the bill', err);
      setProblem(wasClosed ? null : name);
    } finally {
      window.clearTimeout(timer);
      window.removeEventListener('blur', markOpened);
      document.removeEventListener('visibilitychange', markOpened);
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
        {problem && (
          <div>
            <FailedNotice textKey="shareNotOpened" />
            {/* For whoever helps Masi */}
            <p className="text-xs text-soft-ink">({problem})</p>
          </div>
        )}
        {(canShare || !picture) && (
          <ActionButton
            look="whatsapp"
            disabled={!picture}
            icon={<MessageCircle className="w-6 h-6 shrink-0" aria-hidden="true" />}
            text={(x) => x.simple.sendWhatsapp}
            onClick={() => void send()}
          />
        )}
        <ActionButton
          look={canShare || !picture ? 'light' : 'whatsapp'}
          disabled={!picture}
          icon={<Download className="w-6 h-6 shrink-0" aria-hidden="true" />}
          text={(x) => x.simple.saveBillPicture}
          onClick={save}
        />
        <p aria-live="polite" className="text-base text-soft-ink text-center">
          {isSaved
            ? t.simple.pictureSaved
            : canShare || !picture
              ? t.simple.sendWhatsappHelp
              : t.simple.saveBillPictureHelp}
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
