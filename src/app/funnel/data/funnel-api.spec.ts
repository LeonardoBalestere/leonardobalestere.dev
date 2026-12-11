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
    expect(job.notes).toBe('oi');
    expect(job.history.at(-1)).toEqual({ stage: 'toApply', at: opportunity.updatedAt });
    expect((calls[0].init?.headers as Record<string, string>)['Authorization']).toBe('Bearer tok');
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
});
