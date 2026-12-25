import { useCallback, useState, type ReactNode } from 'react';
import { MistakeSheet } from '../components/MistakeSheet';
import { DoneNotice } from '../components/Notice';
import { useApp } from '../context/useApp';
import { loadSplitPeople } from '../repositories/customerHome';
import type { MealEntry, MemberAllocation } from '../types/domain';

/** Lets a customer tell Masi that a meal is wrong. Put `mistakeDialog` anywhere on the page. */
export function useMistake(): {
  /** Missing for family members: only the customer can report */
  onMistake?: (entry: MealEntry) => void;
  mistakeDialog: ReactNode;
} {
  const { currentUser } = useApp();
  const [open, setOpen] = useState<{ entry: MealEntry; people: MemberAllocation[] } | null>(null);
  const [isDone, setIsDone] = useState(false);
  const hideDone = useCallback(() => setIsDone(false), []);

  const onMistake = async (entry: MealEntry) => {
    const people = entry.entryMode === 'detailed' ? await loadSplitPeople(entry) : [];
    setOpen({ entry, people });
  };
  return {
    onMistake: currentUser.role === 'customer' ? onMistake : undefined,
    mistakeDialog: (
      <>
        {open && (
          <MistakeSheet
            entry={open.entry}
            people={open.people}
            onClose={() => setOpen(null)}
            onDone={() => {
              setOpen(null);
              setIsDone(true);
            }}
          />
        )}
        <DoneNotice textKey={isDone ? 'sentToMasi' : null} onHide={hideDone} />
      </>
    ),
  };
}
