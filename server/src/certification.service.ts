import { randomBytes } from 'node:crypto';
import type { Certification, NewCertification, Tracker, TrackerStatus, StudyPlanResponse } from './schema.js';

/** The shared catalog every user (and guest) browses. */
export interface CatalogStore {
  /** Newest first. The same for every viewer; user ids never leave the server. */
  listCatalog(): Certification[];
  /** One entry plus `trackerCount`, the number of users tracking it. */
  findCatalogEntry(id: string): Certification | undefined;
  hasCatalogEntry(id: string): boolean;
  /** Ids of the entries this user added, newest first. Only ever returned to that user. */
  listCreatedIds(userId: number): string[];
  /** Whether this user created the specified catalog entry. */
  isCreatedBy(userId: number, certificationId: string): boolean;
  /**
   * `createdBy` records who added the entry (null for built-in seed entries).
   * Throws `DuplicateCertificationError` when the same title and vendor (case-insensitive) already exist.
   */
  addToCatalog(createdBy: number | null, certification: Certification): void;
  /** Deletes an entry and every user's tracker for it. Authorization is enforced by the API. */
  deleteFromCatalog(id: string): CatalogDeleteResult;
}

export type CatalogDeleteResult = 'deleted' | 'not_found';

/** A user's personal link to a catalog entry, with their exam status. */
export interface TrackerStore {
  listTrackers(userId: number): Tracker[];
  /** Creates the tracker or updates its status. The catalog entry must exist. */
  setTracker(userId: number, certificationId: string, status: TrackerStatus): Tracker;
  /** Returns false when the user wasn't tracking it. */
  removeTracker(userId: number, certificationId: string): boolean;
}

/** Persists the latest generated plan for a signed-in user and certification. */
export interface StudyPlanStore {
  /** Saves or replaces the latest plan for a user and certification. */
  saveStudyPlan(userId: number, certificationId: string, response: StudyPlanResponse): void;

  /** Returns the user's latest saved plan for a certification, if one exists. */
  findStudyPlan(userId: number, certificationId: string): StudyPlanResponse | undefined;
}

export class DuplicateCertificationError extends Error {
  constructor() {
    super('This certification is already in the catalog.');
    this.name = 'DuplicateCertificationError';
  }
}

/** Builds a catalog entry from validated input. The server owns `id` and `createdAt`. */
export function createCatalogEntry(input: NewCertification, now: Date = new Date()): Certification {
  return { ...input, id: createCertificationId(input.title), createdAt: now.toISOString() };
}

export function createCertificationId(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'certification'}-${randomBytes(3).toString('hex')}`;
}
