import { beforeEach, describe, expect, it } from 'vitest';
import { _resetRateLimit, rateLimit } from '@/lib/ratelimit';
beforeEach(_resetRateLimit);
describe('rate limit', () => {
  it('bloqueia após o máximo e libera após a janela', () => {
    for (let i = 0; i < 3; i++) expect(rateLimit('k', 3, 1000, 1000 + i).ok).toBe(true);
    expect(rateLimit('k', 3, 1000, 1500).ok).toBe(false);
    expect(rateLimit('k', 3, 1000, 2100).ok).toBe(true);
  });
  it('chaves são independentes', () => { rateLimit('a', 1, 1000, 0); expect(rateLimit('b', 1, 1000, 1).ok).toBe(true); });
});
