import type {SearchResponse, SearchResult} from './types';

const SEARX_INSTANCES = [
  'https://searx.be',
  'https://search.sapti.me',
  'https://search.ononoki.org',
];

function cleanHtml(value: string): string {
  return value.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#([0-9]+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ').trim();
}

function safeUrl(value: string): string {
  let url = value.replace(/&amp;/g, '&');
  const redirect = url.match(/[?&]uddg=([^&]+)/);
  if (redirect) {
    try { url = decodeURIComponent(redirect[1]); } catch {}
  }
  return /^https?:\/\//i.test(url) ? url : '';
}

function parseDuckDuckGo(html: string, query: string): SearchResponse {
  const results: SearchResult[] = [];
  const anchors = html.matchAll(/<a\b([^>]*?)>([\s\S]*?)<\/a>/gi);
  for (const match of anchors) {
    const attrs = match[1];
    if (!/class=["'][^"']*result__a/i.test(attrs)) continue;
    const href = attrs.match(/href=["']([^"']+)/i)?.[1] ?? '';
    const url = safeUrl(href);
    const title = cleanHtml(match[2]);
    if (url && title) results.push({title, url, description: ''});
    if (results.length >= 8) break;
  }
  const snippets = [...html.matchAll(/<a\b[^>]*class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .map(match => cleanHtml(match[1]));
  results.forEach((item, i) => { item.description = snippets[i] ?? ''; });
  return {query, results, provider: 'duckduckgo'};
}

async function searchDuckDuckGo(query: string): Promise<SearchResponse> {
  const response = await fetch('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(query), {
    headers: {Accept: 'text/html', 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'},
  });
  if (!response.ok) throw new Error('DuckDuckGo search unavailable (' + response.status + ').');
  const result = parseDuckDuckGo(await response.text(), query);
  if (!result.results.length) throw new Error('DuckDuckGo returned no readable results.');
  return result;
}

async function searchSearxng(query: string): Promise<SearchResponse> {
  let lastError: unknown;
  for (const host of SEARX_INSTANCES) {
    try {
      const response = await fetch(host + '/search?q=' + encodeURIComponent(query) + '&format=json', {
        headers: {Accept: 'application/json', 'User-Agent': 'GoAI/1.0'},
      });
      if (!response.ok) throw new Error(host + ' returned ' + response.status);
      const data = await response.json();
      const results: SearchResult[] = (data?.results ?? []).slice(0, 8).map((item: any) => ({
        title: String(item.title ?? 'Untitled'),
        url: safeUrl(String(item.url ?? '')),
        description: String(item.content ?? item.description ?? ''),
        publishedAt: item.publishedDate ? String(item.publishedDate) : undefined,
      })).filter((item: SearchResult) => item.url);
      if (results.length) return {query, results, provider: 'searxng'};
      throw new Error(host + ' returned no results (JSON may be disabled).');
    } catch (error) { lastError = error; }
  }
  throw lastError instanceof Error ? lastError : new Error('All SearXNG instances are unavailable.');
}

function readRpcPayload(raw: string): any {
  const chunks = raw.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim());
  const candidate = chunks.length ? chunks[chunks.length - 1] : raw.trim();
  return candidate ? JSON.parse(candidate) : {};
}

async function youMcpSearch(query: string): Promise<SearchResponse> {
  const endpoint = 'https://api.you.com/mcp/free';
  let sessionId = '';
  let initialized = false;
  const post = async (body: any) => {
    const headers: Record<string, string> = {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
    };
    if (sessionId) headers['MCP-Session-Id'] = sessionId;
    if (initialized) headers['MCP-Protocol-Version'] = '2025-03-26';
    const response = await fetch(endpoint, {method: 'POST', headers, body: JSON.stringify(body)});
    if (!response.ok) throw new Error('You.com MCP request failed (' + response.status + ').');
    const sid = response.headers.get('MCP-Session-Id');
    if (sid) sessionId = sid;
    const raw = await response.text();
    if (!raw.trim()) return {};
    return readRpcPayload(raw);
  };

  await post({
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: {protocolVersion: '2025-03-26', capabilities: {}, clientInfo: {name: 'Go-AI', version: '1.0.0'}},
  });
  initialized = true;
  await post({jsonrpc: '2.0', method: 'notifications/initialized', params: {}});
  const listed = await post({jsonrpc: '2.0', id: 2, method: 'tools/list', params: {}});
  const tools = listed?.result?.tools ?? [];
  const searchTool = tools.find((tool: any) => /you-search|search/i.test(String(tool.name)));
  if (!searchTool) throw new Error('You.com MCP did not expose a search tool.');
  const properties = searchTool.inputSchema?.properties ?? {};
  const queryKey = Object.keys(properties).find(key => /^(query|q|search_query)$/i.test(key)) ?? 'query';
  const args: Record<string, any> = {[queryKey]: query};
  if (properties.count) args.count = 8;
  if (properties.num_results) args.num_results = 8;
  const called = await post({
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: {name: searchTool.name, arguments: args},
  });
  if (called?.error) throw new Error(called.error.message ?? 'You.com search failed.');
  const structured = called?.result?.structuredContent ?? called?.result;
  let payload: any = structured;
  const textBlock = called?.result?.content?.find((part: any) => part.type === 'text')?.text;
  if (textBlock) {
    try { payload = JSON.parse(textBlock); } catch { payload = {text: textBlock}; }
  }
  const rawResults = payload?.results ?? payload?.web?.results ?? payload?.data?.results ?? [];
  let results: SearchResult[] = Array.isArray(rawResults) ? rawResults.map((item: any) => ({
    title: String(item.title ?? item.name ?? 'Untitled'),
    url: safeUrl(String(item.url ?? item.link ?? '')),
    description: String(item.description ?? item.snippet ?? item.content ?? ''),
    publishedAt: item.published_date ? String(item.published_date) : undefined,
  })).filter((item: SearchResult) => item.url) : [];
  if (!results.length && typeof payload?.text === 'string') {
    const links = [...payload.text.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g)];
    results = links.map(match => ({title: match[1], url: match[2], description: payload.text.slice(0, 400)}));
  }
  if (!results.length) throw new Error('You.com returned no parseable search results.');
  return {query, results: results.slice(0, 8), provider: 'you'};
}

export async function searchWeb(query: string, provider: 'you' | 'duckduckgo' | 'searxng' | 'brave', apiKey = ''): Promise<SearchResponse> {
  if (provider === 'you') {
    try { return await youMcpSearch(query); }
    catch (error) {
      try { return await searchSearxng(query); }
      catch { throw error; }
    }
  }
  if (provider === 'duckduckgo') {
    try { return await searchDuckDuckGo(query); }
    catch { return searchSearxng(query); }
  }
  if (provider === 'searxng') return searchSearxng(query);
  const {BraveSearch} = await import('./BraveSearch');
  return new BraveSearch(apiKey).search(query, 8);
}
