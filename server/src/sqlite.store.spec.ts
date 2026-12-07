import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { SqliteStore } from './sqlite.store.js';

describe('SqliteStore migration', () => {
  let dir: string | undefined;

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it('adds the unverified column to a database created before it existed', () => {
    dir = mkdtempSync(join(tmpdir(), 'cs-store-'));
    const path = join(dir, 'old.db');

    // The certifications table as it was before manual (unverified) entries.
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE certifications (
        user_id INTEGER NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, vendor TEXT NOT NULL,
        level TEXT NOT NULL, short_description TEXT NOT NULL, description TEXT NOT NULL,
        intended_for TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (user_id, id)
      );
      INSERT INTO certifications VALUES
        (1, 'old-1', 'Old cert', 'Vendor', 'Associate', 'Short.', 'Long.', '["Engineers"]', '2026-01-01T00:00:00.000Z');
    `);
    old.close();

    const store = new SqliteStore(path);
    try {
      expect(store.listForUser(1)).toEqual([
        {
          id: 'old-1',
          title: 'Old cert',
          vendor: 'Vendor',
          level: 'Associate',
          shortDescription: 'Short.',
          description: 'Long.',
          intendedFor: ['Engineers'],
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ]);
    } finally {
      store.close();
    }
  });
});
