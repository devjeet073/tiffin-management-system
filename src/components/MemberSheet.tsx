import { useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { useApp } from '../context/useApp';
import { useAction } from '../hooks/useAction';
import { tiffinRepository } from '../repositories/tiffinRepository';
import type { RoomMember } from '../types/domain';
import { ActionButton } from './ActionButton';
import { Bi } from './Bi';
import { FailedNotice, type SimpleTextKey } from './Notice';
import { Sheet } from './Sheet';
import { Switch } from './Switch';

const INPUT = 'w-full min-h-14 rounded-2xl glass-input px-4 text-lg';

/** Adds a person to a room, or changes or deletes one */
export function MemberSheet({
  roomId,
  member,
  onClose,
  onDone,
}: {
  roomId: string;
  /** Missing for a new person */
  member?: RoomMember;
  onClose: () => void;
  onDone: (textKey: SimpleTextKey) => void;
}) {
  const { currentUser, t } = useApp();
  const { run, isBusy, hasFailed } = useAction();
  const [name, setName] = useState(member?.name ?? '');
  const [phone, setPhone] = useState(member?.phone ?? '');
  const [canLogin, setCanLogin] = useState(member?.canLogin ?? false);
  const [isActive, setIsActive] = useState(member?.isActive ?? true);
  const [isDeleting, setIsDeleting] = useState(false);

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    void run(
      async () => {
        if (member) {
          await tiffinRepository.updateRoomMember(member.id, { name, phone, canLogin, isActive });
        } else {
          await tiffinRepository.addRoomMember({ roomId, name, phone, canLogin });
        }
      },
      () => onDone('saved')
    );
  };

  if (member && isDeleting) {
    return (
      <Sheet
        title={<Bi text={(x) => `${member.name}: ${x.simple.deleteMemberAsk}`} />}
        onClose={onClose}
      >
        <div className="text-lg">
          <Bi text={(x) => x.simple.deleteMemberHelp} />
        </div>
        {hasFailed && <FailedNotice textKey="failedAgain" />}
        <ActionButton
          look="danger"
          disabled={isBusy}
          text={(x) => x.simple.deleteYes}
          onClick={() =>
            void run(
              () => tiffinRepository.deleteRoomMember(member.id),
              () => onDone('memberDeleted')
            )
          }
        />
        <ActionButton
          look="light"
          disabled={isBusy}
          text={(x) => x.simple.no}
          onClick={() => setIsDeleting(false)}
        />
      </Sheet>
    );
  }

  return (
    <Sheet
      title={<Bi text={(x) => (member ? x.simple.changeMember : x.simple.newMember)} />}
      onClose={onClose}
    >
      <form onSubmit={save} className="space-y-4">
        <label className="block space-y-1.5 text-lg font-semibold">
          <Bi text={(x) => x.simple.memberName} />
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={`${INPUT} mt-1.5 font-normal`}
          />
        </label>
        <label className="block space-y-1.5 text-lg font-semibold">
          <Bi text={(x) => x.simple.phoneOptional} />
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className={`${INPUT} mt-1.5 font-normal`}
          />
        </label>

        {member?.isPrimary ? (
          <p className="text-base text-soft-ink">{t.simple.mainMember}</p>
        ) : (
          <div className="soft-card divide-y divide-line overflow-hidden">
            <Switch isOn={canLogin} onChange={setCanLogin} help={t.simple.memberLoginHelp}>
              <Bi text={(x) => x.simple.memberLogin} />
            </Switch>
            {member && (
              <Switch isOn={isActive} onChange={setIsActive} help={t.simple.memberActiveHelp}>
                <Bi text={(x) => x.simple.memberActive} />
              </Switch>
            )}
          </div>
        )}

        {hasFailed && <FailedNotice textKey="failedAgain" />}
        <ActionButton isSubmit disabled={isBusy} text={(x) => x.simple.save} />
        {member && !member.isPrimary && currentUser.role === 'admin' && (
          <button
            type="button"
            onClick={() => setIsDeleting(true)}
            className="w-full min-h-12 text-lg font-semibold text-rose-700 flex items-center justify-center gap-2"
          >
            <Trash2 className="w-5 h-5 shrink-0" aria-hidden="true" />
            <Bi text={(x) => x.simple.deleteMember} smallClass="text-inherit" />
          </button>
        )}
      </form>
    </Sheet>
  );
}
