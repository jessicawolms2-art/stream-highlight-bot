import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { collectChannelClips } from './pagination.ts';
import { corsHeaders } from 'npm:@supabase/supabase-js@2.120.1/cors';
import { z } from 'npm:zod@3';

const requestSchema = z.object({
  action: z.enum(['search_channels']).optional(), query: z.string().trim().max(100).optional(),
  categorySlug: z.string().max(100).optional(), categorySlugs: z.array(z.string().max(100)).max(30).optional(),
  sortBy: z.enum(['view', 'recent']).optional(),
  timeFilter: z.enum(['1h', '2h', '3h', '4h', '6h', '12h', 'day', '2days', '3days', 'week', '2weeks', 'month', 'all']).optional(),
  limit: z.number().int().min(1).max(100).optional(), cursor: z.string().max(1000000).nullish(),
  language: z.string().max(10).optional(), languages: z.array(z.string().max(10)).max(20).optional(),
  streamerNames: z.array(z.string().trim().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/)).max(20).optional(),
});

const kickHeaders = {
  'Accept': 'application/json',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
};

// Repeated filter changes share the same public Kick page, avoiding duplicate requests.
const pageCache = new Map<string, { expires: number; value: Promise<any> }>();
async function loadKickPage(url: string, timeout: number) {
  const cached = pageCache.get(url);
  if (cached && cached.expires > Date.now()) return await cached.value;
  if (pageCache.size > 500) pageCache.clear();
  const value = (async () => {
    const resp = await fetch(url, { headers: kickHeaders, signal: AbortSignal.timeout(timeout) });
    if (!resp.ok) throw new Error(`Kick no permitió consultar los clips (${resp.status}). Reintenta en unos minutos.`);
    const data = await resp.json();
    if (!Array.isArray(data.clips)) throw new Error('Kick devolvió una respuesta de clips no válida.');
    return data;
  })();
  pageCache.set(url, { expires: Date.now() + 120000, value });
  try { return await value; }
  catch (error) { pageCache.delete(url); throw error; }
}

// Language-specific streamer lists
const spanishStreamers = [
  // España - grandes
  'auronplay', 'ibai', 'elxokas', 'illojuan', 'rubius', 'thegrefg',
  'alexby11', 'willyrex', 'gerardromero', 'davidguapo', 'jordiwild',
  'cheeto', 'zeling', 'werlyb', 'knekro', 'reborn', 'carola', 'cristinini',
  'silithur', 'byviruzz', 'paracetamor', 'zorman', 'mrgranbomba',
  'elmillor', 'momo', 'biyin', 'orslok', 'perxitaa', 'elspsjordi', 'djmariio',
  'ibelky', 'elvisitoo', 'shadoune666', 'kenai', 'luzugames', 'staxx',
  'axozer', 'montanito', 'rakon', 'fargan', 'wismichu', 'lolito', 'polispol',
  'folagor', 'mangelrogel', 'duxo', 'luzu', 'town', 'danirep',
  'windygirk', 'clavicular', 'thenexxx', 'ampeterby7', 'mayichi',
  'jaggerprincesa', 'elded', 'llados', 'xfarganx',
  // España - mid tier
  'sprintman', 'slakun10', 'xpekeoriginal', 'mangel', 'outconsumer',
  'bazaga', 'elrubius', 'djmario', 'punisher_es', 'wakkyjabber',
  'heretics', 'papi_streamer', 'goorgo', 'grefg', 'rafita',
  'kefran', 'loinaz', 'desahogo', 'elanibal', 'byebyesel',
  'adra_diente', 'thewalker00', 'lauty_gr', 'bycalixto', 'missasinfonia',
  // Latam
  'juansguarnizo', 'rivers_gg', 'westcol', 'arigameplays', 'elmariana',
  'fernanfloo', 'ded', 'roier', 'quackity', 'vegetta777',
  'spreen', 'coscu', 'frankkaster', 'robleis', 'demente', 'juegagerman',
  'werevertumorro', 'luisitocomunica', 'dross', 'thedonato', 'rivers',
  'jukijordi', 'yosoylui', 'piker', 'naadro', 'peiitogame',
  'acros99', 'marianeka', 'germangarmendia', 'lokillo', 'missa',
  'flako', 'papigavi', 'cxlvxn', 'exequielk', 'lauter',
  'goniiaa', 'nickfros', 'missclick', 'grefg_official', 'konekta',
  'gusgri', 'faramaox', 'palako', 'pandaancha', 'tobiasxd',
  'zxuno', 'mxm_97', 'thekela', 'rivero', 'wos_live',
  'tatary', 'elonoxd', 'bycalixto', 'nadie_bro', 'elprofe',
  'felipao', 'gonmaro', 'bromas_pesadas', 'chezina', 'soakyermouth',
];

const englishStreamers = [
  // Mega streamers
  'ishowspeed', 'kaicenat', 'xqc', 'adin', 'adinross', 'sketch', 'jynxzi',
  'caseoh', 'caseoh_', 'nickmercs', 'hasanabi', 'amouranth', 'pokimane',
  'tenz', 'shroud', 'ninja', 'tfue', 'faze_swagg', 'clix', 'ronaldo',
  'trainwreckstv', 'roshtein', 'corinnakopf', 'mizkif',
  'nmplol', 'sodapoppin', 'erobb221', 'emiru', 'valkyrae',
  'disguisedtoast', 'sykkuno', 'fuslie', 'lilypichu', 'qtcinderella',
  'moistcr1tikal', 'ludwig', 'atrioc', 'clintstevens', 'yassuo',
  'lacy', 'plaqueboymax', 'duke_dennis', 'agent00', 'yourragegaming',
  'sneako', 'piratesoftware', 'theprimeagen',
  'timthetatman', 'summit1g', 'lirik', 'cohhcarnage',
  'moonmoon', 'forsen', 'nymn', 'esfand', 'tectone',
  'rampagejackson', 'destiny', 'asmongold', 'cdotblam',
  // Mid tier
  'kai_cenat', 'itssliker', 'stakes', 'trainwracks', 'roshtein_',
  'nadia', 'alinity', 'fanfan', 'jericho', 'bawkbasoup',
  'lacari', 'rex_enjoyer', 'darealshooter', 'johnnysins', 'trymacs',
  'myntfps', 'froste', 'hasan', 'charlieputh', 'willneff',
  'poke', 'legend', 'fps_shaka', 'n0thing', 'ohnePixel',
  'anomaly', 'warowl', 'thoomoo', 'jakenbake', 'philza',
  'tubbo', 'ranboo', 'tommyinnit', 'wilbursoot', 'quackityhq',
  'technoblade', 'dream', 'georgenotfound', 'sapnap', 'badboyhalo',
  'jschlatt', 'nihachu', 'eret', 'foolish_gamers', 'hannahxxrose',
  'purpled', 'antfrost', 'connoreatspants', 'michaelmreeves', 'rtgame',
  'callmecarson', 'slimecicle', 'smajor1995', 'captainsparklez', 'seapeekay',
  'krtzyy', 'nymn', 'nani', 'blaustoise', 'gmhikaru',
  'botezlive', 'andreabot', 'chessbrah', 'eric_hansen', 'alexandradanilova',
  'octavian', 'tyler1', 'imaqtpie', 'doublelift', 'sneakylol',
  'cloak', 'couragejd', 'drdisrespect', 'nickeh30', 'sypherpk',
  'mongraal', 'benjyfishy', 'airwaks', 'noahreyli', 'av0idance_gg',
];

const portugueseStreamers = [
  // Brasil - grandes
  'casimito', 'gaules', 'loud_coringa', 'baiano', 'yoda', 'cellbit',
  'felps', 'liminha', 'msjp', 'pfrancob', 'meduska',
  'alanzoka', 'coreano', 'gaulesdota', 'flakes_power', 'nobru',
  'rakin', 'brtt', 'snapback', 'tec_play', 'evelyn_celeste',
  'k1ng_mango', 'loud_thurzin', 'loud_lipe', 'aspaszin', 'chelo_lol',
  // Mid tier
  'shady_zy', 'lendario2k', 'thiago_lira', 'jukes', 'pedrinhobom',
  'lucas1', 'leozinn', 'v1centhoo', 'mafer', 'vinizinhoo',
  'saadhak', 'bstrdd', 'drufinha', 'funkyg', 'paco_plays',
  'kayovz', 'juliobrcr', 'ruxic', 'farias_h', 'godoygab',
  'crvk', 'pedrinhobr', 'saulohenry', 'xandao_rpg', 'mith',
  'sheymuv', 'pandafx', 'guiguiplay', 'nicolasmagalhaes', 'letsgo_jr',
];

const frenchStreamers = [
  // Grandes
  'squeezie', 'domingo', 'gotaga', 'mickalow', 'blitzstream',
  'joueur_du_grenier', 'antoinedaniell', 'zerator',
  'alphacast', 'deujna', 'okocat', 'solary', 'kameto',
  'rivenpaints', 'ponce', 'ultia', 'sardoche', 'mynthos',
  // Mid tier
  'siphano', 'antoinefb', 'doigby', 'alderiate', 'antoine_flow',
  'cookiefr', 'bakapym', 'inoxia', 'sosopro', 'narkuss',
  'lebouseuh', 'yuzux', 'skyyart', 'xari', 'alohastream',
  'exiion', 'shaunz', 'darkvipersag', 'lirik_fr', 'locklear',
];

const germanStreamers = [
  'trymacs', 'papaplatte', 'knossi', 'rewinside', 'gronkh',
  'dner', 'hasbi', 'maximilian_', 'ungespielt', 'gnu',
  'florentin', 'amar', 'gernstl', 'pietsmiet', 'sturmwaffel',
  'rumathra', 'ramuneliit', 'fabiank', 'elotrix', 'bonjwa',
  'mangobaum', 'karaoke_de', 'fitty', 'lautenschlaeger', 'thilo_b',
];

const koreanStreamers = [
  'lck_global', 'faker', 'gumayusi', 'keria', 'oner', 'zeus',
  'chovy', 'lehends', 'showmaker', 'ruler', 'canyon',
  'bdd', 'pyosik', 'viper_lol', 'deft', 'beryl',
];

const russianStreamers = [
  'buster', 'papich', 'mellstroy', 'twitchru', 'ubirock',
  'evelone192', 'segall', 'lizzard', 'alloha_stream', 'fortniterus',
];

const streamersByLang: Record<string, string[]> = {
  es: spanishStreamers,
  en: englishStreamers,
  pt: portugueseStreamers,
  fr: frenchStreamers,
  de: germanStreamers,
  ko: koreanStreamers,
  ru: russianStreamers,
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const parsed = requestSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return new Response(JSON.stringify({ success: false, error: 'Filtros no válidos', fields: parsed.error.flatten() }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
    const body = parsed.data;
    const {
      action, query,
      categorySlug, categorySlugs,
      sortBy = 'view', timeFilter = 'week',
      limit = 40, cursor,
      language, languages,
      streamerNames,
    } = body;

    const catList: string[] = categorySlugs || (categorySlug && categorySlug !== 'all' ? [categorySlug] : []);
    const langList: string[] = languages && languages.length > 0
      ? languages
      : (language ? [language] : ['es']);
    const streamerList: string[] = [...new Set<string>((streamerNames || []).map((s: string) => s.trim().toLowerCase()))];

    // Handle channel search
    if (action === 'search_channels' && query) {
      console.log(`Searching Kick channels for: ${query}`);
      try {
        const searchUrl = `https://kick.com/api/v2/search?query=${encodeURIComponent(query)}`;
        const searchResponse = await fetch(searchUrl, { headers: kickHeaders });

        if (searchResponse.ok) {
          const searchData = await searchResponse.json();
          const channels = (searchData.channels || []).map((ch: any) => ({
            id: ch.id, slug: ch.slug || ch.channel_slug,
            username: ch.user?.username || ch.slug || query,
            profile_pic: ch.user?.profile_pic || ch.profile_pic || '',
            is_live: ch.livestream !== null,
            viewer_count: ch.livestream?.viewer_count || 0,
            category: ch.livestream?.categories?.[0]?.name || ch.recent_categories?.[0]?.name || '',
          }));
          return new Response(JSON.stringify({ success: true, channels }), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }

        const directUrl = `https://kick.com/api/v2/channels/${query.toLowerCase()}`;
        const directResponse = await fetch(directUrl, { headers: kickHeaders });
        if (directResponse.ok) {
          const ch = await directResponse.json();
          return new Response(JSON.stringify({
            success: true, channels: [{
              id: ch.id, slug: ch.slug, username: ch.user?.username || ch.slug,
              profile_pic: ch.user?.profile_pic || '', is_live: ch.livestream !== null,
              viewer_count: ch.livestream?.viewer_count || 0,
              category: ch.livestream?.categories?.[0]?.name || '',
            }],
          }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        return new Response(JSON.stringify({ success: true, channels: [] }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      } catch {
        return new Response(JSON.stringify({ success: false, channels: [], error: 'Search failed' }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    const needsAllLangs = langList.includes('all') || langList.length === 0;

    console.log(`Fetching Kick clips - categories: ${catList}, sort: ${sortBy}, time: ${timeFilter}, languages: ${langList}, streamers: ${streamerList}`);

    const allClips: any[] = [];
    const seenClipIds = new Set<string>();
    const categoriesSet = new Map<string, string>();

    const startTime = Date.now();
    const TIME_BUDGET_MS = 25000;
    const BATCH_SIZE = 20;
    let channelContinuation: { totalFound: number; nextCursor: string | null; warning?: string } | undefined;

    // Time mapping
    const getTimeParam = (filter: string): { kickTime: string; hoursLimit: number } => {
      const map: Record<string, { kickTime: string; hoursLimit: number }> = {
        '1h': { kickTime: 'day', hoursLimit: 1 }, '2h': { kickTime: 'day', hoursLimit: 2 },
        '3h': { kickTime: 'day', hoursLimit: 3 }, '4h': { kickTime: 'day', hoursLimit: 4 },
        '6h': { kickTime: 'day', hoursLimit: 6 }, '12h': { kickTime: 'day', hoursLimit: 12 },
        'day': { kickTime: 'day', hoursLimit: 24 }, '2days': { kickTime: 'week', hoursLimit: 48 },
        '3days': { kickTime: 'week', hoursLimit: 72 }, 'week': { kickTime: 'week', hoursLimit: 168 },
        '2weeks': { kickTime: 'month', hoursLimit: 336 }, 'month': { kickTime: 'month', hoursLimit: 720 },
        'all': { kickTime: 'all', hoursLimit: 999999 },
      };
      return map[filter] || { kickTime: 'week', hoursLimit: 168 };
    };

    const timeParams = getTimeParam(timeFilter);
    const getSortParam = (sort: string): string => sort === 'recent' ? 'date' : 'view';

    const isWithinTimeLimit = (createdAt: string): boolean => {
      if (!createdAt) return false;
      try {
        const clipDate = new Date(createdAt);
        if (isNaN(clipDate.getTime())) return false;
        const diffHours = (Date.now() - clipDate.getTime()) / (1000 * 60 * 60);
        return diffHours >= 0 && diffHours <= timeParams.hoursLimit;
      } catch { return false; }
    };

    const addClip = (clip: any) => {
      const clipId = clip.id || clip.clip_id;
      if (clipId && !seenClipIds.has(String(clipId))) {
        seenClipIds.add(String(clipId));
        allClips.push(clip);
        if (clip.category) categoriesSet.set(clip.category.slug, clip.category.name);
      }
    };

    const fetchStreamerClips = async (streamer: string): Promise<any[]> => {
      try {
        const result = await collectChannelClips({
          streamers: [streamer], limit: 40, maxPages: 1, deadline: startTime + 18000,
          accepts: c => isWithinTimeLimit(c.created_at), compare: () => 0,
          load: async (_s, upstreamCursor) => {
            const params = new URLSearchParams({ sort: getSortParam(sortBy), time: timeParams.kickTime });
            if (upstreamCursor) params.set('cursor', upstreamCursor);
            return await loadKickPage(`https://kick.com/api/v2/channels/${encodeURIComponent(streamer)}/clips?${params}`, 4000);
          },
        });
        return result.clips;
      } catch (error) { console.warn(`Could not fetch Kick channel ${streamer}: ${error instanceof Error ? error.message : 'request failed'}`); }
      return [];
    };

    const fetchCategoryClips = async (cat: string, maxPages: number): Promise<any[]> => {
      const clips: any[] = [];
      for (let page = 1; page <= maxPages; page++) {
        if (Date.now() - startTime > TIME_BUDGET_MS) break;
        try {
          const url = `https://kick.com/api/v2/categories/${cat}/clips?sort=${getSortParam(sortBy)}&time=${timeParams.kickTime}&page=${page}`;
          const resp = await fetch(url, { headers: kickHeaders });
          if (!resp.ok) break;
          const data = await resp.json();
          const pageClips = data.clips || data.data || [];
          if (pageClips.length === 0) break;
          for (const c of pageClips) {
            if (isWithinTimeLimit(c.created_at)) clips.push(c);
          }
        } catch { break; }
      }
      return clips;
    };

    // CASE 1: Specific streamers requested
    if (streamerList.length > 0) {
      console.log(`Fetching clips from ${streamerList.length} specific streamers`);
      const result = await collectChannelClips({
        streamers: streamerList, cursor: cursor || undefined, limit: Math.min(100, Math.max(1, Number(limit) || 40)),
        deadline: startTime + 18000,
        load: async (streamer, upstreamCursor) => {
          const params = new URLSearchParams({ sort: getSortParam(sortBy), time: timeParams.kickTime });
          if (upstreamCursor) params.set('cursor', upstreamCursor);
          const data = await loadKickPage(`https://kick.com/api/v2/channels/${encodeURIComponent(streamer)}/clips?${params}`,
            Math.max(1, Math.min(5000, startTime + 22000 - Date.now())));
          console.log(`Kick channel ${streamer}: ${data.clips.length} clips, continuation: ${Boolean(data.nextCursor)}`);
          return data;
        },
        accepts: clip => isWithinTimeLimit(clip.created_at) && (catList.length === 0 || catList.includes(clip.category?.slug)),
        compare: sortBy === 'recent'
          ? (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          : (a, b) => (b.views || b.view_count || 0) - (a.views || a.view_count || 0),
      });
      result.clips.forEach(addClip);
      channelContinuation = result;
      console.log(`Specific streamer clips: ${allClips.length}`);
    }

    // CASE 2: Category filter (with or without language) - fetch from category endpoint
    if (catList.length > 0 && streamerList.length === 0) {
      console.log(`Fetching clips from ${catList.length} categories`);
      for (const cat of catList) {
        if (Date.now() - startTime > TIME_BUDGET_MS) break;
        const clips = await fetchCategoryClips(cat, 30);
        clips.forEach(addClip);
      }
      console.log(`Category clips: ${allClips.length}`);
    }

    // CASE 3: No specific streamers AND no categories → fetch from language streamers + general
    if (streamerList.length === 0 && catList.length === 0) {
      // Build streamer pool from selected languages
      const streamersToFetch: string[] = [];
      if (needsAllLangs) {
        for (const list of Object.values(streamersByLang)) streamersToFetch.push(...list);
      } else {
        for (const lang of langList) {
          const list = streamersByLang[lang];
          if (list) streamersToFetch.push(...list);
        }
      }
      const uniqueStreamers = [...new Set(streamersToFetch)];

      if (uniqueStreamers.length > 0) {
        console.log(`Fetching clips from ${uniqueStreamers.length} language-based streamers`);
        for (let i = 0; i < uniqueStreamers.length; i += BATCH_SIZE) {
          if (Date.now() - startTime > TIME_BUDGET_MS) break;
          const batch = uniqueStreamers.slice(i, i + BATCH_SIZE);
          const results = await Promise.all(batch.map(fetchStreamerClips));
          for (const clips of results) clips.forEach(addClip);
        }
        console.log(`Streamer clips: ${allClips.length}`);
      }

      // Fill from general endpoint if still low
      if (allClips.length < 200) {
        console.log('Fetching additional clips from general endpoint...');
        for (let page = 1; page <= 30; page++) {
          if (Date.now() - startTime > TIME_BUDGET_MS) break;
          try {
            const url = `https://kick.com/api/v2/clips?sort=${getSortParam(sortBy)}&time=${timeParams.kickTime}&page=${page}`;
            const resp = await fetch(url, { headers: kickHeaders });
            if (!resp.ok) break;
            const data = await resp.json();
            const pageClips = data.clips || data.data || [];
            if (pageClips.length === 0) break;
            for (const c of pageClips) {
              if (isWithinTimeLimit(c.created_at)) addClip(c);
            }
          } catch { break; }
        }
        console.log(`After general: ${allClips.length}`);
      }
    }

    console.log(`Total clips collected: ${allClips.length}, time: ${Date.now() - startTime}ms`);

    // Apply filters
    let filteredClips = allClips;

    // Filter by category if streamers were fetched but category was also selected
    if (catList.length > 0 && streamerList.length > 0) {
      filteredClips = filteredClips.filter(clip => {
        const catSlug = clip.category?.slug;
        return catSlug && catList.some(c => catSlug === c || catSlug.includes(c) || c.includes(catSlug));
      });
    }

    // Filter by language when using streamer clips with no streamer filter
    // (language streamers already give language, but general endpoint needs filtering)
    // For category clips: try to filter by channel language if possible
    // We use the streamer slug to match against known language lists
    if (!needsAllLangs && catList.length > 0 && streamerList.length === 0) {
      // Build set of streamers per language for fast lookup
      const allowedStreamers = new Set<string>();
      for (const lang of langList) {
        const list = streamersByLang[lang];
        if (list) list.forEach(s => allowedStreamers.add(s.toLowerCase()));
      }
      // Only filter if we have known streamers for the selected languages
      if (allowedStreamers.size > 0) {
        const beforeCount = filteredClips.length;
        const langFiltered = filteredClips.filter(clip => {
          const channelSlug = (clip.channel?.slug || clip.channel?.username || '').toLowerCase();
          return allowedStreamers.has(channelSlug);
        });
        // Only apply language filter from categories if it doesn't remove everything
        if (langFiltered.length > 0) {
          filteredClips = langFiltered;
        }
        console.log(`Language filter on category clips: ${beforeCount} -> ${filteredClips.length}`);
      }
    }

    // Sort
    if (sortBy === 'recent') {
      filteredClips.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    } else {
      filteredClips.sort((a, b) => (b.views || b.view_count || 0) - (a.views || a.view_count || 0));
    }

    // Paginate
    const startIndex = !channelContinuation && cursor ? parseInt(cursor, 10) : 0;
    const endIndex = startIndex + limit;
    const paginatedClips = filteredClips.slice(startIndex, endIndex);
    const nextCursor = channelContinuation ? channelContinuation.nextCursor : (endIndex < filteredClips.length ? endIndex.toString() : null);

    const formattedClips = paginatedClips.map((clip: any) => ({
      id: clip.id || clip.clip_id,
      title: clip.title || 'Sin título',
      broadcaster_name: clip.channel?.username || clip.creator?.username || clip.broadcaster_name || 'Unknown',
      game_name: clip.category?.name || clip.category_name || 'Unknown',
      thumbnail_url: clip.thumbnail_url || clip.thumbnail || '',
      view_count: clip.views || clip.view_count || 0,
      duration: clip.duration || 0,
      created_at: clip.created_at || new Date().toISOString(),
      url: `https://kick.com/${clip.channel?.slug || clip.channel?.username || 'clip'}?clip=${clip.id || clip.clip_id}`,
      embed_url: clip.clip_url || clip.video_url || '',
      platform: 'kick',
    }));

    return new Response(
      JSON.stringify({
        success: true, clips: formattedClips,
        categories: Array.from(categoriesSet.entries()).map(([slug, name]) => ({ id: slug, name })),
        totalFound: channelContinuation?.totalFound ?? filteredClips.length, nextCursor, warning: channelContinuation?.warning,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error fetching Kick clips:', error);
    return new Response(
      JSON.stringify({ success: false, error: error instanceof Error ? error.message : 'Unknown error', clips: [], categories: [], totalFound: 0 }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
