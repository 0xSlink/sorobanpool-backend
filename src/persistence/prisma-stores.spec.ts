import { logSlowQuery } from './prisma-stores.js';

describe('slow query logging', () => {
  it('logs one redacted query shape and duration when the threshold is exceeded', async () => {
    const logs: unknown[] = [];
    let time = 0;
    const result = await logSlowQuery('User:findMany', 5, async () => {
      time = 8;
      return 'result';
    }, (entry) => logs.push(entry), () => time);

    expect(result).toBe('result');
    expect(logs).toEqual([{ event: 'slow_query', query: 'User:findMany', durationMs: 8 }]);
  });
});
