import type { ReactNode } from 'react';

/** Only the picture of a switch, for inside a button */
export function SwitchMark({ isOn }: { isOn: boolean }) {
  return (
    <span
      className={`w-13 h-8 p-1 rounded-full shrink-0 transition-colors ${isOn ? 'bg-leaf' : 'bg-slate-400'}`}
    >
      <span
        className={`block w-6 h-6 rounded-full bg-white transition-transform ${isOn ? 'translate-x-5' : ''}`}
      />
    </span>
  );
}

/** A setting that is on or off. The whole row can be tapped. */
export function Switch({
  isOn,
  onChange,
  children,
  help,
}: {
  isOn: boolean;
  onChange: (isOn: boolean) => void;
  children: ReactNode;
  help?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOn}
      onClick={() => onChange(!isOn)}
      className="w-full min-h-14 px-4 py-3 flex items-center gap-4 text-left"
    >
      <span className="flex-1 min-w-0">
        <span className="block text-lg font-semibold leading-snug">{children}</span>
        {help && <span className="block text-base text-soft-ink leading-snug mt-1">{help}</span>}
      </span>
      <SwitchMark isOn={isOn} />
    </button>
  );
}
