export interface ChannelPage {
  clips: any[];
  nextCursor?: string | null;
}

interface Continuation {
  version: 1;
  sources: Record<string, string | null>;
  pending: any[];
  delivered: number;
}

// Empty pages are not exhaustion: Kick can return a continuation with zero clips.
export async function collectChannelClips(options: {
  streamers: string[];
  cursor?: string;
  limit: number;
  deadline: number;
  load: (streamer: string, cursor?: string) => Promise<ChannelPage>;
  accepts: (clip: any) => boolean;
  compare: (a: any, b: any) => number;
  maxPages?: number;
}) {
  let state: Continuation = {
    version: 1,
    sources: Object.fromEntries(options.streamers.map(s => [s, ''])),
    pending: [],
    delivered: 0,
  };
  if (options.cursor) {
    state = JSON.parse(options.cursor);
    if (state.version !== 1 || !Array.isArray(state.pending) ||
        !state.sources || options.streamers.some(s => !(s in state.sources))) {
      throw new Error('Continuación inválida. Actualiza la búsqueda.');
    }
  }
  const seen = new Set(state.pending.map(c => String(c.id || c.clip_id)));
  const visited = new Set<string>();
  let pages = 0;
  let warning: string | undefined;
  while (state.pending.length < options.limit && Date.now() < options.deadline && pages < (options.maxPages ?? 5)) {
    const active = options.streamers.filter(s => state.sources[s] !== null);
    if (!active.length) break;
    for (const streamer of active) {
      if (Date.now() >= options.deadline || state.pending.length >= options.limit || pages >= (options.maxPages ?? 5)) break;
      const cursor = state.sources[streamer] || undefined;
      const key = JSON.stringify([streamer, cursor]);
      if (visited.has(key)) throw new Error('Kick repitió una página. Reintenta la búsqueda.');
      visited.add(key);
      let page: ChannelPage;
      try { page = await options.load(streamer, cursor); }
      catch (error) {
        if (!state.pending.length) throw error;
        warning = error instanceof Error ? error.message : 'Kick no respondió. Reintenta para seguir cargando.';
        break;
      }
      pages++;
      for (const clip of page.clips) {
        const id = String(clip.id || clip.clip_id || '');
        if (id && !seen.has(id) && options.accepts(clip)) {
          seen.add(id);
          state.pending.push(clip);
        }
      }
      state.sources[streamer] = page.nextCursor || null;
    }
    if (warning) break;
  }
  state.pending.sort(options.compare);
  const clips = state.pending.splice(0, options.limit);
  state.delivered += clips.length;
  const hasMore = state.pending.length > 0 || Object.values(state.sources).some(c => c !== null);
  return {
    clips,
    totalFound: state.delivered + state.pending.length,
    nextCursor: hasMore ? JSON.stringify(state) : null,
    warning,
  };
}