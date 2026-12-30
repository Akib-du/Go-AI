import type {SearchResponse} from './types';

export class BraveSearch {
  constructor(private readonly apiKey: string) {}

  async search(query: string, count = 6): Promise<SearchResponse> {
    if (!this.apiKey.trim()) {
      throw new Error('Add a Brave Search API key in Settings to enable web search.');
    }
    const url = 'https://api.search.brave.com/res/v1/web/search?q=' +
      encodeURIComponent(query) + '&count=' + Math.min(Math.max(count, 1), 10);
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'X-Subscription-Token': this.apiKey,
      },
    });
    if (!response.ok) {
      throw new Error('Search failed (' + response.status + '). Check the API key or try again.');
    }
    const data = await response.json();
    const results = (data?.web?.results ?? []).map((item: any) => ({
      title: String(item.title ?? 'Untitled'),
      url: String(item.url ?? ''),
      description: String(item.description ?? ''),
      publishedAt: item.age,
    })).filter((item: any) => item.url);
    return {query, results, provider: 'brave'};
  }
}
