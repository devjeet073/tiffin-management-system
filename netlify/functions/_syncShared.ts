export type Row = Record<string, any>;

export interface SyncPayload {
  settings?: Row[];
  users?: Row[];
  rooms?: Row[];
  members?: Row[];
  pricingRules?: Row[];
  subscriptions?: Row[];
  recurringSchedules?: Row[];
  mealEntries?: Row[];
  mealRequests?: Row[];
  bills?: Row[];
  payments?: Row[];
  balanceAdjustments?: Row[];
  notifications?: Row[];
}

export interface RejectedRow {
  table: keyof SyncPayload;
  id: string;
  error: string;
}

export type EachRow = (
  table: keyof SyncPayload,
  rows: Row[] | undefined,
  save: (row: Row) => Promise<void>
) => Promise<void>;

/** Saves rows one by one so a single bad row cannot block everything after it. */
export function createRowSaver(rejected: RejectedRow[]): EachRow {
  return async (table, rows, save) => {
    for (const row of rows ?? []) {
      try {
        await save(row);
      } catch (error) {
        rejected.push({
          table,
          id: String(row.id),
          error: error instanceof Error ? error.message : 'Could not be saved',
        });
      }
    }
  };
}

export function iso(v: unknown): string {
  if (!v) return new Date().toISOString();
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

export function optIso(v: unknown): string | undefined {
  return v ? iso(v) : undefined;
}

/** Client timestamp, never later than now, so a wrong clock cannot block later edits. */
export function stamp(v: unknown): string {
  const time = Date.parse(iso(v));
  const now = Date.now();
  return new Date(Number.isNaN(time) ? now : Math.min(time, now)).toISOString();
}
