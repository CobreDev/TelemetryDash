import { describe, expect, it } from 'vitest';
import { newestOnly } from './freshness';

describe('answers out of order', () => {
  it('drops one that arrives after a later request has answered, and its failure', () => {
    const ask = newestOnly();
    const [first, second] = [ask(), ask()];
    expect(second.take()).toBe(true);
    expect(first.matters()).toBe(false);
    expect(first.take()).toBe(false);
  });

  it('takes a slow answer while nothing newer has', () => {
    const ask = newestOnly();
    const [first, second] = [ask(), ask()];
    expect(first.take()).toBe(true);
    expect(second.take()).toBe(true);
  });
});
