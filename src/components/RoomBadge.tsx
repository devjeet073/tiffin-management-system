import type { Room } from '../types/domain';

/** The room's photo, or its number when it has none */
export function RoomBadge({ room, isGood = false }: { room: Room; isGood?: boolean }) {
  if (room.photo) {
    return (
      <img
        src={room.photo}
        alt=""
        className={`w-14 h-14 rounded-2xl object-cover shrink-0 border-2 ${
          isGood ? 'border-leaf' : 'border-turmeric'
        }`}
      />
    );
  }
  return (
    <span
      className={`min-w-12 max-w-24 h-12 px-2 rounded-2xl flex items-center justify-center text-base font-bold shrink-0 overflow-hidden ${
        isGood ? 'bg-leaf-tint text-leaf' : 'bg-turmeric text-terracotta-dark'
      }`}
    >
      {room.roomNumber}
    </span>
  );
}

/** The number next to the name, only when a photo has taken its place */
export function RoomNumber({ room }: { room: Room }) {
  if (!room.photo || room.roomNumber === room.primaryCustomerName) return null;
  return <span className="block text-base text-soft-ink leading-tight">{room.roomNumber}</span>;
}
