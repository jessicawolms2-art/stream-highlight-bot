import { strict as assert } from 'node:assert';
import { collectChannelClips } from './pagination.ts';

const clip = (id: string, age = 0) => ({ id, age, views: 10 });
const base = {
  streamers: ['luquitarodriguez'], limit: 2, deadline: Infinity,
  accepts: (c: any) => c.age <= 24,
  compare: (a: any, b: any) => b.views - a.views,
};

Deno.test('continues after empty Kick pages instead of losing channel clips', async () => {
  const calls: (string | undefined)[] = [];
  const result = await collectChannelClips({ ...base, load: async (_s, cursor) => {
    calls.push(cursor);
    return cursor ? { clips: [clip('a'), clip('b')], nextCursor: null }
      : { clips: [], nextCursor: 'second' };
  }});
  assert.deepEqual(calls, [undefined, 'second']);
  assert.equal(result.clips.length, 2);
});

Deno.test('preserves overflow and upstream cursor to load every channel clip', async () => {
  const load = async (_s: string, cursor?: string) => cursor
    ? { clips: [clip('d')], nextCursor: null }
    : { clips: [clip('a'), clip('b'), clip('c')], nextCursor: 'second' };
  const first = await collectChannelClips({ ...base, load });
  const second = await collectChannelClips({ ...base, load, cursor: first.nextCursor! });
  assert.deepEqual([...first.clips, ...second.clips].map(c => c.id), ['a', 'b', 'c', 'd']);
  assert.equal(second.nextCursor, null);
  assert.equal(second.totalFound, 4);
});

Deno.test('skips out-of-period clips without discarding later matching pages', async () => {
  const result = await collectChannelClips({ ...base, load: async (_s, cursor) => cursor
    ? { clips: [clip('recent')], nextCursor: null }
    : { clips: [clip('old', 48)], nextCursor: 'second' } });
  assert.deepEqual(result.clips.map(c => c.id), ['recent']);
});

Deno.test('keeps continuation when the time budget ends before clips are found', async () => {
  const first = await collectChannelClips({ ...base, deadline: 0, load: async () => { throw Error('must not fetch'); } });
  assert.equal(first.clips.length, 0);
  assert.ok(first.nextCursor);
});

Deno.test('does not turn upstream failure into an empty successful result', async () => {
  await assert.rejects(() => collectChannelClips({ ...base, load: async () => { throw Error('Kick 403'); } }), /Kick 403/);
});

Deno.test('retains collected clips and failed page continuation on a rate limit', async () => {
  const first = await collectChannelClips({ ...base, load: async (_s, cursor) => {
    if (cursor) throw Error('Kick 429');
    return { clips: [clip('a')], nextCursor: 'second' };
  }});
  assert.deepEqual(first.clips.map(c => c.id), ['a']);
  assert.equal(first.warning, 'Kick 429');
  const second = await collectChannelClips({ ...base, cursor: first.nextCursor!, load: async (_s, cursor) => {
    assert.equal(cursor, 'second');
    return { clips: [clip('b')], nextCursor: null };
  }});
  assert.equal(second.totalFound, 2);
});