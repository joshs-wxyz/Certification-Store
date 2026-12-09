import type { GenerateContentResponse } from '@google/genai';
import type { ValidationSource, WebSearchInfo } from './schema.js';

/** At most this many grounding sources are passed on to the client. */
const MAX_SOURCES = 5;

/**
 * Reads what Google Search contributed from the grounding metadata. Sources come from Google, not the
 * model's text, so they are real pages (https only, deduplicated, capped). The list can be empty even
 * when search ran: the API sometimes omits chunks when combined with structured output.
 */
export function readWebSearch(response: Pick<GenerateContentResponse, 'candidates'>): WebSearchInfo {
  const metadata = response.candidates?.[0]?.groundingMetadata;
  const sources: ValidationSource[] = [];
  const seen = new Set<string>();
  for (const chunk of metadata?.groundingChunks ?? []) {
    const url = chunk.web?.uri;
    if (!url || !url.startsWith('https://') || seen.has(url)) continue;
    seen.add(url);
    sources.push({ title: (chunk.web?.title || chunk.web?.domain || 'Web source').slice(0, 200), url });
    if (sources.length >= MAX_SOURCES) break;
  }
  const used = (metadata?.webSearchQueries?.length ?? 0) > 0 || sources.length > 0;
  return { used, sources };
}
