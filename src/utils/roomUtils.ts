import type { Room } from '../types/domain';

/** The person Masi knows the room by, or the room's own name */
export function roomPerson(room: Room): string {
  return room.primaryCustomerName || room.name;
}
