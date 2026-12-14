/** Mirrors `TRACKER_STATUSES` / `TrackerSchema` in `server/src/schema.ts`. Change both sides together. */
export const TRACKER_STATUSES = ['in_progress', 'passed', 'failed'] as const;
export type TrackerStatus = (typeof TRACKER_STATUSES)[number];

export const TRACKER_STATUS_LABELS: Record<TrackerStatus, string> = {
  in_progress: 'In progress',
  passed: 'Passed',
  failed: 'Failed',
};

/** Chip style per status (`.chip--*` utilities in styles.scss). */
export const TRACKER_STATUS_CHIP: Record<TrackerStatus, string> = {
  in_progress: 'chip--neutral',
  passed: 'chip--success',
  failed: 'chip--error',
};

/** A user's personal link to a catalog entry. */
export interface Tracker {
  certificationId: string;
  status: TrackerStatus;
  createdAt: string;
  updatedAt: string;
}
