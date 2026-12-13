import { HttpFunnelApi } from './funnel-api';

describe('HttpFunnelApi', () => {
  const opportunity = {
    id: '6f1c2d3e-0000-4000-8000-000000000001',
    status: 'ToApply',
    discardReason: null,
    title: 'Backend .NET',
    company: 'Acme',
    url: 'https://example.com/job',
    location: 'Remoto',
    channel: 'LinkedIn',
    origin: 'Manual',
    fitScore: null,
    fitReason: null,
    terms: ['C#'],
    appliedAt: null,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-02T10:00:00Z',
    version: 3,
  };
  const calls: { url: string; init?: RequestInit }[] = [];

  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith('/notes') && init?.method === 'GET') return Response.json({ notes: 'oi' });
      if (url.endsWith('/opportunities')) return Response.json({ items: [opportunity] });
      if (url.endsWith('/transitions')) return Response.json({ version: 4 });
      return new Response(null, { status: 204 });
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('maps the /v1 list to the board and sends the token', async () => {
    const api = new HttpFunnelApi('http://api', () => 'tok');

    const [job] = await api.getJobs();

    expect(job.id).toBe(opportunity.id);
    expect(job.stage).toBe('toApply');
    expect(job.origin).toBe('manual');
    expect(job.history.at(-1)).toEqual({ stage: 'toApply', at: opportunity.updatedAt });
    expect((calls[0].init?.headers as Record<string, string>)['Authorization']).toBe('Bearer tok');
  });

  it('loads the board with one request, the list, and reads notes on demand', async () => {
    const api = new HttpFunnelApi('http://api', () => 'tok');

    await api.getJobs();
    expect(calls.map((call) => call.url)).toEqual(['http://api/v1/opportunities']);

    expect(await api.getNotes(opportunity.id)).toBe('oi');
    expect(calls[1].url).toBe(`http://api/v1/opportunities/${opportunity.id}/notes`);
  });

  it('fails the notes read instead of answering empty notes', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }));
    const api = new HttpFunnelApi('http://api', () => 'tok');

    await expect(api.getNotes(opportunity.id)).rejects.toThrow();
  });

  it('moves with the API enum names and the version the list showed', async () => {
    const api = new HttpFunnelApi('http://api', () => 'tok');
    await api.getJobs();

    await api.moveJob(opportunity.id, 'discarded', 'companyRejected');

    const move = calls.find((call) => call.url.endsWith('/transitions'))!;
    expect(JSON.parse(move.init!.body as string)).toEqual({
      status: 'Discarded',
      discardReason: 'RejectedByCompany',
      version: 3,
    });
  });

  it('reads Accepted and Duplicate as their own Status and Discard Reason', async () => {
    const accepted = { ...opportunity, id: 'a', status: 'Accepted' };
    const duplicate = { ...opportunity, id: 'd', status: 'Discarded', discardReason: 'Duplicate' };
    vi.stubGlobal('fetch', async (url: string) =>
      url.endsWith('/notes')
        ? Response.json({ notes: '' })
        : Response.json({ items: [accepted, duplicate] }),
    );
    const api = new HttpFunnelApi('http://api', () => 'tok');

    const [a, d] = await api.getJobs();

    expect(a.stage).toBe('accepted');
    expect(d.stage).toBe('discarded');
    expect(d.discardReason).toBe('duplicate');
  });

  it('sends Accepted and Duplicate to the API', async () => {
    const api = new HttpFunnelApi('http://api', () => 'tok');
    await api.getJobs();

    await api.moveJob(opportunity.id, 'accepted');
    await api.moveJob(opportunity.id, 'discarded', 'duplicate');

    const [accept, discard] = calls
      .filter((call) => call.url.endsWith('/transitions'))
      .map((call) => JSON.parse(call.init!.body as string));
    expect(accept.status).toBe('Accepted');
    expect(discard).toMatchObject({ status: 'Discarded', discardReason: 'Duplicate' });
  });
});
