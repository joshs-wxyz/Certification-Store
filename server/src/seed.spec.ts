import { afterEach, describe, expect, it } from 'vitest';
import { CertificationSchema } from './schema.js';
import { SEED_CERTIFICATIONS, seedCatalog } from './seed.js';
import { SqliteStore } from './sqlite.store.js';

describe('catalog seed', () => {
  let store: SqliteStore | undefined;

  afterEach(() => {
    store?.close();
    store = undefined;
  });

  it('has three valid, distinct entries that follow the draft rules (no URLs, prices or percentages)', () => {
    expect(SEED_CERTIFICATIONS).toHaveLength(3);
    for (const entry of SEED_CERTIFICATIONS) {
      expect(CertificationSchema.parse(entry)).toEqual(entry);
      expect(JSON.stringify(entry)).not.toMatch(/https?:\/\/|www\.|[$€£]\s*\d|\d+\s*%/i);
    }
    const keys = SEED_CERTIFICATIONS.map(({ title, vendor }) => `${title}|${vendor}`.toLowerCase());
    expect(new Set(keys).size).toBe(3);
    expect(new Set(SEED_CERTIFICATIONS.map(({ id }) => id)).size).toBe(3);
  });

  it('fills an empty catalog', () => {
    store = new SqliteStore(':memory:');
    expect(seedCatalog(store)).toBe(3);
    expect(store.listCatalog().map(({ id }) => id).sort()).toEqual(SEED_CERTIFICATIONS.map(({ id }) => id).sort());
  });

  it('does nothing when the catalog already has entries, so restarts never duplicate', () => {
    store = new SqliteStore(':memory:');
    seedCatalog(store);
    expect(seedCatalog(store)).toBe(0);
    expect(store.listCatalog()).toHaveLength(3);
  });

});
