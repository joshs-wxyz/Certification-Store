import { DatabaseSync } from 'node:sqlite';
import type { AuthStore, AuthUser } from './auth.service.js';
import {
  DuplicateCertificationError,
  type CatalogDeleteResult,
  type CatalogStore,
  type TrackerStore,
  type StudyPlanStore,
} from './certification.service.js';
import type { Certification, StudyPlanResponse, Tracker, TrackerStatus } from './schema.js';

/** SQLITE_CONSTRAINT_UNIQUE extended result code. */
const SQLITE_CONSTRAINT_UNIQUE = 2067;

type CatalogRow = Omit<Certification, 'intendedFor' | 'unverified' | 'trackerCount'> & {
  intendedFor: string;
  unverified: number;
};

const CATALOG_COLUMNS = `id, title, vendor, level, short_description AS shortDescription,
  description, intended_for AS intendedFor, created_at AS createdAt, unverified`;

export class SqliteStore implements AuthStore, CatalogStore, TrackerStore, StudyPlanStore {
  private readonly database: DatabaseSync;

  constructor(path: string) {
    this.database = new DatabaseSync(path);
    this.database.exec('PRAGMA journal_mode = WAL');
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        username TEXT,
        password_salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS auth_sessions_expires_at ON auth_sessions(expires_at);

      -- The per-user catalogs were replaced by the shared catalog plus trackers (no data migration).
      DROP INDEX IF EXISTS certifications_by_user;
      DROP TABLE IF EXISTS certifications;

      CREATE TABLE IF NOT EXISTS catalog_certifications (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        vendor TEXT NOT NULL,
        level TEXT NOT NULL,
        short_description TEXT NOT NULL,
        description TEXT NOT NULL,
        intended_for TEXT NOT NULL,
        unverified INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
      );
      -- lower() folds ASCII only, which is enough to catch the common duplicates.
      CREATE UNIQUE INDEX IF NOT EXISTS catalog_title_vendor
        ON catalog_certifications(lower(title), lower(vendor));
      CREATE INDEX IF NOT EXISTS catalog_created_at ON catalog_certifications(created_at DESC);

      CREATE TABLE IF NOT EXISTS certification_trackers (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        certification_id TEXT NOT NULL REFERENCES catalog_certifications(id) ON DELETE CASCADE,
        status TEXT NOT NULL CHECK (status IN ('in_progress', 'passed', 'failed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, certification_id)
      );
      CREATE INDEX IF NOT EXISTS trackers_by_certification ON certification_trackers(certification_id);
      CREATE TABLE IF NOT EXISTS study_plans (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        certification_id TEXT NOT NULL REFERENCES catalog_certifications(id) ON DELETE CASCADE,
        response TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, certification_id)
      );
      CREATE INDEX IF NOT EXISTS study_plans_by_certification ON study_plans(certification_id);

      -- This table stores guest study plans without user association.
      CREATE TABLE IF NOT EXISTS study_plans (
        user_id INTEGER NOT NULL,
        certification_id TEXT NOT NULL,
        response TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, certification_id)
      );
      CREATE INDEX IF NOT EXISTS study_plans_by_user
        ON study_plans(user_id, updated_at DESC);
    `);
    const userColumns = this.database.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
    if (!userColumns.some(({ name }) => name === 'username')) {
      this.database.exec('ALTER TABLE users ADD COLUMN username TEXT');
    }
    this.database.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS users_username ON users(username COLLATE NOCASE) WHERE username IS NOT NULL',
    );
    this.database.exec('PRAGMA foreign_keys = ON');
  }

  createUser(user: Omit<AuthUser, 'id'> & { passwordSalt: string; passwordHash: string }): AuthUser {
    const result = this.database
      .prepare(
        'INSERT INTO users (name, email, username, password_salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(user.name, user.email, user.username ?? null, user.passwordSalt, user.passwordHash, new Date().toISOString());
    return {
      id: Number(result.lastInsertRowid),
      name: user.name,
      email: user.email,
      ...(user.username ? { username: user.username } : {}),
    };
  }

  findUserByEmail(email: string) {
    return this.database
      .prepare(
        'SELECT id, name, email, username, password_salt AS passwordSalt, password_hash AS passwordHash FROM users WHERE email = ?',
      )
      .get(email) as
      | (AuthUser & { passwordSalt: string; passwordHash: string })
      | undefined;
  }

  findUserByUsername(username: string) {
    return this.database
      .prepare(
        'SELECT id, name, email, username, password_salt AS passwordSalt, password_hash AS passwordHash FROM users WHERE username = ? COLLATE NOCASE',
      )
      .get(username) as
      | (AuthUser & { passwordSalt: string; passwordHash: string })
      | undefined;
  }

  updateUserPassword(userId: number, passwordSalt: string, passwordHash: string): void {
    this.database
      .prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?')
      .run(passwordSalt, passwordHash, userId);
  }

  createSession(userId: number, tokenHash: string, expiresAt: string): void {
    this.database.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(new Date().toISOString());
    this.database.prepare('INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(tokenHash, userId, expiresAt);
  }

  findUserBySession(tokenHash: string, now: string): AuthUser | undefined {
    const row = this.database
      .prepare(
        `SELECT users.id, users.name, users.email, users.username
         FROM auth_sessions
         JOIN users ON users.id = auth_sessions.user_id
         WHERE auth_sessions.token_hash = ? AND auth_sessions.expires_at > ?`,
      )
      .get(tokenHash, now) as (AuthUser & { username: string | null }) | undefined;
    if (!row) return undefined;
    const { username, ...user } = row;
    return { ...user, ...(username ? { username } : {}) };
  }

  deleteSession(tokenHash: string): void {
    this.database.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(tokenHash);
  }

  listCatalog(): Certification[] {
    const rows = this.database
      .prepare(`SELECT ${CATALOG_COLUMNS} FROM catalog_certifications ORDER BY created_at DESC, id`)
      .all() as CatalogRow[];
    return rows.map(toCertification);
  }

  findCatalogEntry(id: string): Certification | undefined {
    const row = this.database
      .prepare(
        `SELECT ${CATALOG_COLUMNS},
                (SELECT COUNT(*) FROM certification_trackers WHERE certification_id = catalog_certifications.id) AS trackerCount
         FROM catalog_certifications WHERE id = ?`,
      )
      .get(id) as (CatalogRow & { trackerCount: number }) | undefined;
    if (!row) return undefined;
    const { trackerCount, ...entry } = row;
    return { ...toCertification(entry), trackerCount: Number(trackerCount) };
  }

  hasCatalogEntry(id: string): boolean {
    return this.database.prepare('SELECT 1 FROM catalog_certifications WHERE id = ?').get(id) !== undefined;
  }

  listCreatedIds(userId: number): string[] {
    const rows = this.database
      .prepare('SELECT id FROM catalog_certifications WHERE created_by = ? ORDER BY created_at DESC, id')
      .all(userId) as Array<{ id: string }>;
    return rows.map(({ id }) => id);
  }

  isCreatedBy(userId: number, certificationId: string): boolean {
    return this.database
      .prepare('SELECT 1 FROM catalog_certifications WHERE id = ? AND created_by = ?')
      .get(certificationId, userId) !== undefined;
  }

  addToCatalog(createdBy: number | null, certification: Certification): void {
    try {
      this.database
        .prepare(
          `INSERT INTO catalog_certifications
           (id, title, vendor, level, short_description, description, intended_for, unverified, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          certification.id,
          certification.title,
          certification.vendor,
          certification.level,
          certification.shortDescription,
          certification.description,
          JSON.stringify(certification.intendedFor),
          certification.unverified ? 1 : 0,
          createdBy,
          certification.createdAt,
        );
    } catch (error) {
      if ((error as { errcode?: unknown }).errcode === SQLITE_CONSTRAINT_UNIQUE) {
        throw new DuplicateCertificationError();
      }
      throw error;
    }
  }

  deleteFromCatalog(id: string): CatalogDeleteResult {
    // Every user's tracker for this entry goes with it (ON DELETE CASCADE).
    const result = this.database.prepare('DELETE FROM catalog_certifications WHERE id = ?').run(id);
    return Number(result.changes) > 0 ? 'deleted' : 'not_found';
  }

  listTrackers(userId: number): Tracker[] {
    return this.database
      .prepare(
        `SELECT certification_id AS certificationId, status, created_at AS createdAt, updated_at AS updatedAt
         FROM certification_trackers WHERE user_id = ? ORDER BY updated_at DESC, certification_id`,
      )
      .all(userId) as Tracker[];
  }

  setTracker(userId: number, certificationId: string, status: TrackerStatus): Tracker {
    const now = new Date().toISOString();
    return this.database
      .prepare(
        `INSERT INTO certification_trackers (user_id, certification_id, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (user_id, certification_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at
         RETURNING certification_id AS certificationId, status, created_at AS createdAt, updated_at AS updatedAt`,
      )
      .get(userId, certificationId, status, now, now) as Tracker;
  }

  removeTracker(userId: number, certificationId: string): boolean {
    const result = this.database
      .prepare('DELETE FROM certification_trackers WHERE user_id = ? AND certification_id = ?')
      .run(userId, certificationId);
    return Number(result.changes) > 0;
  }

  /** Saves or replaces the latest study plan for a user and certification. */
  saveStudyPlan(userId: number, certificationId: string, response: StudyPlanResponse): void {
    const now = new Date().toISOString();

    this.database
      .prepare(
        `INSERT INTO study_plans
         (user_id, certification_id, response, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, certification_id)
         DO UPDATE SET
           response = excluded.response,
           updated_at = excluded.updated_at`,
      )
      .run(
        userId,
        certificationId,
        JSON.stringify(response),
        now,
        now,
      );
  }

  /** Loads the latest saved study plan owned by a user. */
  findStudyPlan(userId: number, certificationId: string): StudyPlanResponse | undefined {
    const row = this.database
      .prepare(
        `SELECT response
         FROM study_plans
         WHERE user_id = ? AND certification_id = ?`,
      )
      .get(userId, certificationId) as { response: string } | undefined;

    if (!row) return undefined;

    return JSON.parse(row.response) as StudyPlanResponse;
  }

  close(): void {
    this.database.close();
  }
}

function toCertification({ unverified, ...row }: CatalogRow): Certification {
  return {
    ...row,
    intendedFor: parseIntendedFor(row.intendedFor),
    // The flag appears only when true, so AI-checked entries keep the plain shape.
    ...(unverified ? { unverified: true } : {}),
  };
}

function parseIntendedFor(value: string): string[] {
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== 'string')) {
    throw new Error('Stored certification audience data is invalid.');
  }
  return parsed;
}
