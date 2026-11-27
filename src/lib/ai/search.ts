import { z } from 'zod';
import { askModel } from './client';
import { SEARCH_SYSTEM, searchPrompt } from './prompts';

export const searchFiltersSchema = z.object({
  q: z.string().trim().max(120).default(''),
  category: z.string().nullable().default(null),
  state: z.string().nullable().default(null),
  max_price_reais: z.number().positive().max(100_000_000).nullable().default(null),
});
export type SearchFilters = { q: string; category: string | null; state: string | null; maxPriceCents: number | null };

/** Extrai e valida o JSON mesmo que o modelo o envolva em texto/markdown; qualquer valor fora da lista é descartado. */
export function parseFilters(raw: string, cats: { slug: string }[]): SearchFilters | null {
  const m = /\{[\s\S]*\}/.exec(raw); if (!m) return null;
  let j: unknown; try { j = JSON.parse(m[0]); } catch { return null; }
  const p = searchFiltersSchema.safeParse(j); if (!p.success) return null;
  const v = p.data;
  return {
    q: v.q.replace(/[%,()*]/g, ' ').replace(/\s+/g, ' ').trim(),
    category: v.category && cats.some((c) => c.slug === v.category) ? v.category : null,
    state: v.state && /^[A-Za-z]{2}$/.test(v.state) ? v.state.toUpperCase() : null,
    maxPriceCents: v.max_price_reais ? Math.round(v.max_price_reais * 100) : null,
  };
}
export async function interpretSearch(query: string, cats: { slug: string; name: string }[]): Promise<SearchFilters | null> {
  const raw = await askModel({ system: SEARCH_SYSTEM, user: searchPrompt(query, cats), maxTokens: 200 });
  return parseFilters(raw, cats);
}
