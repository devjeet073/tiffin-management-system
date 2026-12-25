import type { Room } from '../types/domain';

const MAX_LENGTH = 60_000;

/** A small JPEG inside a text, or empty for a removed photo. The server checks with this too. */
export function isRoomPhoto(value: unknown): value is string {
  return (
    value === '' ||
    (typeof value === 'string' &&
      value.length <= MAX_LENGTH &&
      /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value))
  );
}

/** The server leaves out the photos this phone already has; they are put back from its own rooms. */
export function withKnownPhotos(incoming: Room[], local: Room[]): Room[] {
  const byId = new Map(local.map((room) => [room.id, room]));
  return incoming.map((room) => {
    if (room.photo !== undefined || !room.photoHash) return room;
    const known = byId.get(room.id);
    return known?.photo && known.photoHash === room.photoHash
      ? { ...room, photo: known.photo }
      : // Without the hash the next sync brings the photo
        { ...room, photoHash: undefined };
  });
}

/** Hashes of the photos that are on this phone exactly as on the server */
export function knownPhotoHashes(rooms: Room[]): string {
  return rooms
    .filter((room) => room.syncStatus === 'synced' && room.photo && room.photoHash)
    .map((room) => room.photoHash)
    .join(',');
}
