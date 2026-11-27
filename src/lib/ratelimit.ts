// Limitador simples em memória (janela deslizante) para ações sensíveis (login, cadastro, recuperação).
// Em produção multi-instância (Vercel), complemente com o rate limit do Supabase Auth e/ou um store
// compartilhado (ex.: Upstash/Redis). Documentado em docs/SEGURANCA.md.
const hits = new Map<string, number[]>();

export function rateLimit(key: string, max = 5, windowMs = 60_000, now = Date.now()): { ok: boolean; retryAfterMs: number } {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    hits.set(key, recent);
    return { ok: false, retryAfterMs: windowMs - (now - recent[0]) };
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10_000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return { ok: true, retryAfterMs: 0 };
}
export const _resetRateLimit = () => hits.clear();
