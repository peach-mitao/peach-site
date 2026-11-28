export const HELP_SEARCH_PATH = '/.well-known/search';

export interface HelpSearchEnv {
  HELP_SEARCH_URL?: string;
}

const headers = {'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-store'};
const helpPages = new Set(['/help/', '/en/help/']);
const origin = 'https://peach.video';

async function readQuery(request: Request): Promise<unknown> {
  if (request.method === 'GET') return new URL(request.url).searchParams.get('q');
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(4096);
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (length + value.length > bytes.length) {
      await reader.cancel();
      return null;
    }
    bytes.set(value, length);
    length += value.length;
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
  return request.headers.get('content-type')?.split(';')[0] === 'application/json' ? JSON.parse(text)?.q : text;
}

function sourcePage(key: string) {
  const url = new URL(key, origin);
  const cleanPath = url.pathname.replace(/\.md$/, '').replace(/\/index(?:\.html)?$/, '').replace(/\/*$/, '/');
  return url.origin === origin && helpPages.has(cleanPath) ? origin + cleanPath : null;
}

type Chunk = { item?: { key?: string }; text?: string; score?: number };

export async function handleHelpSearch(request: Request, env: HelpSearchEnv): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'QUERY')
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, QUERY' } });
  const raw = await readQuery(request).catch(() => null);
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 500)
    return new Response('Enter a search question of 1 to 500 characters.', { status: 400, headers });
  const unavailable = () => new Response('Peach help search is temporarily unavailable.', { status: 503, headers });
  if (!env.HELP_SEARCH_URL) return unavailable();
  try {
    const remote = await fetch(env.HELP_SEARCH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: raw.trim() }] }),
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
    });
    if (remote.status === 429)
      return new Response('Peach help search is rate limited.', { status: 429, headers: { ...headers, 'Retry-After': '60' } });
    if (!remote.ok) return unavailable();
    const data = await remote.json() as {success: boolean; result?: {chunks?: Chunk[]}};
    if (!data.success || !Array.isArray(data.result?.chunks)) return unavailable();
    const sections = data.result.chunks.slice(0, 4).flatMap(chunk => {
      if (typeof chunk?.item?.key !== 'string' || typeof chunk.text !== 'string' ||
          typeof chunk.score !== 'number' || !Number.isFinite(chunk.score)) return [];
      const url = sourcePage(chunk.item.key);
      return url ? [`## ${url} (score: ${chunk.score.toFixed(3)})\n\n${chunk.text.slice(0, 5500)}`] : [];
    });
    return new Response('# Search results\n\n' + (sections.length ? sections.join('\n\n---\n\n') : 'No matching Peach help pages.'), { headers });
  } catch {
    return unavailable();
  }
}
