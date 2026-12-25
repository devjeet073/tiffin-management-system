import { useApp } from '../context/useApp';

const STYLE_MAP: Record<string, string> = {
  approved: 'bg-[#E9F3EA] text-[#2E4F32] border-[#C6DEC8]',
  verified: 'bg-[#E9F3EA] text-[#2E4F32] border-[#C6DEC8]',
  paid: 'bg-[#E9F3EA] text-[#2E4F32] border-[#C6DEC8]',
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  partially_paid: 'bg-amber-50 text-amber-800 border-amber-200',
  cancellation_requested: 'bg-amber-50 text-amber-700 border-amber-200',
  correction_requested: 'bg-amber-50 text-amber-700 border-amber-200',
  finalized: 'bg-[#FDEBCB] text-[#A8431F] border-[#F0DFC8]',
  carried_forward: 'bg-slate-100 text-slate-600 border-slate-200',
  draft: 'bg-slate-100 text-slate-600 border-slate-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
  overdue: 'bg-rose-50 text-rose-700 border-rose-200',
};

export function StatusBadge({ status }: { status: string }) {
  const { t } = useApp();
  const label =
    (t.statuses as Record<string, string>)[status] ?? status.replace(/_/g, ' ');
  const cls = STYLE_MAP[status] ?? 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border ${cls}`}
    >
      {label}
    </span>
  );
}
