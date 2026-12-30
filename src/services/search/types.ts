export type SearchResult = {
  title: string;
  url: string;
  description: string;
  publishedAt?: string;
};

export type SearchResponse = {
  query: string;
  results: SearchResult[];
  provider: 'you' | 'duckduckgo' | 'searxng' | 'brave';
};
