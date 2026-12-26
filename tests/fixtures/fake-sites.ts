/** Stands in for the live sites of brokers, so that no test ever makes a real request. */
export interface FakeSites {
  fetchImpl: typeof fetch;
  /** Every address requested, in order. */
  requests: string[];
  /** Answer for every site; replace it to change what the next checks see. */
  respond(url: string): Response | Promise<Response>;
}

export const page = (body: string, init?: ResponseInit): Response =>
  new Response(`<!doctype html><html><head><title>People search</title></head><body>${body}</body></html>`, init);

export const EMPTY_PAGE = '<h1>Search</h1><p>We looked everywhere for this person.</p>';

export function fakeSites(): FakeSites {
  const sites: FakeSites = {
    requests: [],
    respond: () => page(EMPTY_PAGE),
    fetchImpl: async (input) => {
      const url = String(input);
      sites.requests.push(url);
      return sites.respond(url);
    },
  };
  return sites;
}
