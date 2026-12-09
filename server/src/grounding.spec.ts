import { describe, expect, it } from 'vitest';
import { readWebSearch } from './grounding.js';

const withMetadata = (groundingMetadata: object) => ({ candidates: [{ groundingMetadata }] }) as never;

describe('readWebSearch', () => {
  it('reports no search when there is no grounding metadata', () => {
    expect(readWebSearch({ candidates: [{}] } as never)).toEqual({ used: false, sources: [] });
    expect(readWebSearch({} as never)).toEqual({ used: false, sources: [] });
  });

  it('returns https sources from grounding chunks, deduplicated', () => {
    const result = readWebSearch(
      withMetadata({
        webSearchQueries: ['Claude Certified Architect Anthropic'],
        groundingChunks: [
          { web: { uri: 'https://example.com/a', title: 'Official page' } },
          { web: { uri: 'https://example.com/a', title: 'Duplicate' } },
          { web: { uri: 'http://insecure.example.com', title: 'Not https' } },
          { web: { uri: 'https://example.com/b', domain: 'example.com' } },
          { maps: {} },
        ],
      }),
    );
    expect(result).toEqual({
      used: true,
      sources: [
        { title: 'Official page', url: 'https://example.com/a' },
        { title: 'example.com', url: 'https://example.com/b' },
      ],
    });
  });

  it('caps the number of sources at five', () => {
    const chunks = Array.from({ length: 8 }, (_, i) => ({ web: { uri: `https://example.com/${i}`, title: `${i}` } }));
    expect(readWebSearch(withMetadata({ groundingChunks: chunks })).sources).toHaveLength(5);
  });

  it('counts search as used when queries ran but no chunks came back', () => {
    expect(readWebSearch(withMetadata({ webSearchQueries: ['q'], groundingChunks: [] }))).toEqual({
      used: true,
      sources: [],
    });
  });
});
