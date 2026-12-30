import {searchWeb} from './KeylessSearch';
import type {SearchResult} from './types';

export type ResearchBundle = {results: SearchResult[]; pageText: string; citations: string[]};
const stripHtml = (html: string) => html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\s+/g, ' ').trim();

export function queryNeedsResearch(query: string) {
  return /\b(latest|current|today|tonight|this week|recent|news|202[5-9]|2030|price|weather|forecast|exchange rate|population|statistics|research paper|source|citation|look up|search the web)\b/i.test(query)
    || /সর্বশেষ|বর্তমান|আজকে|আজকের|সাম্প্রতিক|দাম|আবহাওয়া|তথ্যসূত্র|খুঁজে দাও/.test(query);
}
export async function researchWeb(query: string, provider: 'you' | 'duckduckgo' | 'searxng' | 'brave', apiKey = ''): Promise<ResearchBundle> {
  const response = await searchWeb(query, provider, apiKey);
  const results = response.results.slice(0, 5);
  const pages = await Promise.all(results.slice(0, 3).map(async item => {
    try {
      const res = await fetch(item.url, {headers: {'User-Agent': 'Mozilla/5.0 GoAI/1.0'}});
      if (!res.ok) return '';
      const html = await res.text();
      return '[' + item.title + '] ' + item.url + '\n' + stripHtml(html).slice(0, 5500);
    } catch { return ''; }
  }));
  return {
    results,
    pageText: pages.filter(Boolean).join('\n\n').slice(0, 14000),
    citations: results.map(item => item.title + ' — ' + item.url),
  };
}
export function researchPrompt(bundle: ResearchBundle) {
  return 'Use the following web research as supporting evidence. Do not invent facts. Cite sources inline as [1], [2], etc. If sources disagree or content is unavailable, say so.\n\n'
    + bundle.pageText + '\n\nSources:\n'
    + bundle.citations.map((item, i) => '[' + (i + 1) + '] ' + item).join('\n');
}
