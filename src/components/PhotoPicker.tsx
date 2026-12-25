import { useRef, type ChangeEvent } from 'react';
import { Camera, ImagePlus, Trash2 } from 'lucide-react';
import { useAction } from '../hooks/useAction';
import { shrinkPhoto } from '../utils/shrinkPhoto';
import { Bi } from './Bi';
import { FailedNotice } from './Notice';

/** Takes or chooses a photo. It is saved with the rest of the form. */
export function PhotoPicker({
  photo,
  onChange,
}: {
  photo: string;
  onChange: (photo: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const { run, isBusy, hasFailed } = useAction();

  const choose = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // So that the same photo can be chosen again
    e.target.value = '';
    if (file) void run(async () => onChange(await shrinkPhoto(file)));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        {photo ? (
          <img src={photo} alt="" className="w-20 h-20 rounded-2xl object-cover shrink-0" />
        ) : (
          <span className="w-20 h-20 rounded-2xl bg-turmeric text-terracotta-dark flex items-center justify-center shrink-0">
            <Camera className="w-8 h-8" aria-hidden="true" />
          </span>
        )}
        <input ref={input} type="file" accept="image/*" onChange={choose} className="hidden" />
        <button
          type="button"
          disabled={isBusy}
          onClick={() => input.current?.click()}
          className="flex-1 min-h-12 px-3 rounded-2xl glass-btn-light text-base font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {!photo && <ImagePlus className="w-5 h-5 shrink-0" aria-hidden="true" />}
          <Bi
            text={(x) => (photo ? x.simple.changePhoto : x.simple.addPhoto)}
            smallClass="text-inherit"
          />
        </button>
        {photo && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="w-12 h-12 rounded-2xl border border-line bg-white text-rose-700 flex items-center justify-center shrink-0"
          >
            <Trash2 className="w-5 h-5" aria-hidden="true" />
            <span className="sr-only">
              <Bi text={(x) => x.simple.removePhoto} />
            </span>
          </button>
        )}
      </div>
      {hasFailed && <FailedNotice textKey="photoFailed" />}
    </div>
  );
}
