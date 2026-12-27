import { FunnelApiError, HttpFunnelApi } from './funnel-api';

describe('HttpFunnelApi', () => {
  const opportunity = {
    id: '6f1c2d3e-0000-4000-8000-000000000001',
    postingId: '0123456789abcdef',
    status: 'ToApply',
    discardReason: null,
    title: 'Backend .NET',
    company: 'Acme',
    url: 'https://example.com/job',
    location: 'Remoto',
    channel: 'LinkedIn',
    origin: 'Manual',
    workMode: 'Hybrid',
    level: 'Pleno',
    international: true,
    salaryText: 'R$ 12 mil',
    publishedAt: '2026-11-30',
    fitScore: null,
    fitReason: null,
    terms: ['C#'],
    appliedAt: null,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-02T10:00:00Z',
    statusEnteredAt: '2026-12-01T10:00:00Z',
    lastFollowUpAt: null,
    followUpDueAt: null,
    followUpDue: false,
    version: 3,
  };
  const calls: { url: string; init?: RequestInit }[] = [];

  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith('/notes') && init?.method === 'GET') return Response.json({ notes: 'oi' });
      if (new URL(url).pathname === '/v1/opportunities')
        return Response.json({ items: [opportunity] });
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
    expect(job.history.at(-1)).toEqual({ stage: 'toApply', at: opportunity.statusEnteredAt });
    expect(job.followUpDue).toBe(false);
    expect((calls[0].init?.headers as Record<string, string>)['Authorization']).toBe('Bearer tok');
  });

  it('finds the Opportunity of a posting in the whole list, unfiltered', async () => {
    const api = new HttpFunnelApi('http://api', () => 'tok');

    expect((await api.findByPosting('0123456789abcdef'))?.id).toBe(opportunity.id);
    expect(await api.findByPosting('fedcba9876543210')).toBeNull();
    expect(calls.map((call) => call.url)).toEqual([
      'http://api/v1/opportunities',
      'http://api/v1/opportunities',
    ]);
  });

  it('reads the demonstration anonymously, with no Authorization header', async () => {
    const api = new HttpFunnelApi('http://api', () => null);

    const [job] = await api.getJobs();

    expect(job.id).toBe(opportunity.id);
    expect(calls[0].init?.headers as Record<string, string>).not.toHaveProperty('Authorization');
  });

  it('answers a 429 as a FunnelApiError the board can explain', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 429 }));
    const api = new HttpFunnelApi('http://api', () => null);

    const error = await api.getJobs().catch((e: unknown) => e);

    expect((error as FunnelApiError).status).toBe(429);
  });

  it('fails as unreachable when the environment has no API', async () => {
    const api = new HttpFunnelApi('', () => null, { configured: false });

    const error = await api.getJobs().catch((e: unknown) => e);

    expect((error as FunnelApiError).status).toBe(0);
    expect(calls).toEqual([]);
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

  it('answers where the Opportunity stands after a Status change', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url.endsWith('/transitions')
        ? Response.json({
            id: opportunity.id,
            status: 'Applied',
            discardReason: null,
            appliedAt: '2026-12-03T10:00:00Z',
            statusEnteredAt: '2026-12-03T10:00:00Z',
            followUpDueAt: '2026-12-10T10:00:00Z',
            followUpDue: false,
            version: 4,
          })
        : Response.json({ items: [opportunity] }),
    );
    const api = new HttpFunnelApi('http://api', () => 'tok');
    await api.getJobs();

    expect(await api.moveJob(opportunity.id, 'applied')).toEqual({
      stage: 'applied',
      discardReason: undefined,
      appliedAt: '2026-12-03T10:00:00Z',
      statusEnteredAt: '2026-12-03T10:00:00Z',
      followUpDue: false,
      followUpDueAt: '2026-12-10T10:00:00Z',
    });
  });

  it('reads whether an Opportunity is due for a follow-up from the list', async () => {
    const due = {
      ...opportunity,
      status: 'Interview',
      followUpDue: true,
      followUpDueAt: '2026-12-08T10:00:00Z',
      lastFollowUpAt: '2026-12-01T10:00:00Z',
    };
    vi.stubGlobal('fetch', async () => Response.json({ items: [due] }));
    const api = new HttpFunnelApi('http://api', () => 'tok');

    const [job] = await api.getJobs();

    expect(job).toMatchObject({
      stage: 'interview',
      followUpDue: true,
      followUpDueAt: '2026-12-08T10:00:00Z',
      lastFollowUpAt: '2026-12-01T10:00:00Z',
    });
  });

  it('records a follow-up and keeps the version it answers', async () => {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith('/follow-ups'))
        return Response.json({
          id: opportunity.id,
          lastFollowUpAt: '2026-12-27T10:00:00Z',
          followUpDueAt: '2027-01-03T10:00:00Z',
          version: 9,
        });
      return Response.json({ items: [opportunity] });
    });
    const api = new HttpFunnelApi('http://api', () => 'tok');
    await api.getJobs();

    const followedUp = await api.recordFollowUp(opportunity.id);
    await api.moveJob(opportunity.id, 'applied').catch(() => undefined);

    expect(followedUp).toEqual({
      lastFollowUpAt: '2026-12-27T10:00:00Z',
      followUpDueAt: '2027-01-03T10:00:00Z',
    });
    const post = calls.find((call) => call.url.endsWith('/follow-ups'))!;
    expect(post.init?.method).toBe('POST');
    expect(post.url).toBe(`http://api/v1/opportunities/${opportunity.id}/follow-ups`);
    const move = calls.find((call) => call.url.endsWith('/transitions'))!;
    expect(JSON.parse(move.init!.body as string).version).toBe(9);
  });

  it('turns a refusal into a FunnelApiError with the problem details', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({ status: 422, detail: 'Cannot skip Applied.' }, { status: 422 }),
    );
    const api = new HttpFunnelApi('http://api', () => 'tok');

    const error = await api.moveJob(opportunity.id, 'interview').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(FunnelApiError);
    expect((error as FunnelApiError).status).toBe(422);
    expect((error as FunnelApiError).problem?.detail).toBe('Cannot skip Applied.');
  });

  it('turns a network failure into a FunnelApiError with status 0', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    const api = new HttpFunnelApi('http://api', () => 'tok');

    const error = await api.saveNotes(opportunity.id, 'x').catch((e: unknown) => e);

    expect((error as FunnelApiError).status).toBe(0);
  });

  describe('registerPosting', () => {
    const posting = {
      title: 'Backend .NET',
      company: 'Acme',
      url: 'https://example.com/job',
      workMode: 'remote' as const,
      terms: ['C#'],
    };

    function answer(status: number, body: unknown) {
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        return Response.json(body, { status });
      });
    }

    it('sends a Manual posting with no fit assessment to Catalog and answers 201 as created', async () => {
      answer(201, { postingId: 'abc' });
      const api = new HttpFunnelApi('http://api', () => 'tok');

      expect(await api.registerPosting(posting)).toEqual({ kind: 'created', postingId: 'abc' });

      const sent = JSON.parse(calls.at(-1)!.init!.body as string);
      expect(calls.at(-1)!.url).toBe('http://api/v1/postings');
      expect(calls.at(-1)!.init!.method).toBe('POST');
      expect(sent).toMatchObject({
        origin: 'Manual',
        workMode: 'Remote',
        terms: [{ spelling: 'C#' }],
      });
      expect(sent.fitScore).toBeUndefined();
      expect(sent.fitReason).toBeUndefined();
    });

    it('answers 200 as the posting Catalog already had', async () => {
      answer(200, { postingId: 'abc' });
      const api = new HttpFunnelApi('http://api', () => 'tok');

      expect(await api.registerPosting(posting)).toEqual({ kind: 'existing', postingId: 'abc' });
    });

    it('answers a validation problem with the errors by field', async () => {
      answer(400, {
        status: 400,
        errors: { url: ['An absolute http or https link is required.'] },
      });
      const api = new HttpFunnelApi('http://api', () => 'tok');

      expect(await api.registerPosting(posting)).toEqual({
        kind: 'invalid',
        errors: { url: ['An absolute http or https link is required.'] },
      });
    });
  });

  describe('duplicate candidates', () => {
    const view = (postingId: string) => ({
      postingId,
      title: 'Backend .NET',
      company: 'Acme',
      url: `https://example.com/${postingId}`,
      location: '',
      workMode: 'OnSite',
      level: '',
      channel: 'LinkedIn',
      origin: 'EmailAlert',
      publishedAt: null,
      catalogedAt: '2026-12-01T10:00:00Z',
    });

    it("lists the pending pairs from Catalog in the board's terms", async () => {
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        return Response.json({
          items: [
            { id: 'c1', detectedAt: '2026-12-02T10:00:00Z', existing: view('a'), new: view('b') },
          ],
        });
      });
      const api = new HttpFunnelApi('http://api', () => 'tok');

      const [pair] = await api.getDuplicates();

      expect(calls[0].url).toBe('http://api/v1/duplicate-candidates');
      expect(pair.existing.postingId).toBe('a');
      expect(pair.new).toMatchObject({ postingId: 'b', workMode: 'onSite', origin: 'emailAlert' });
      expect(pair.new.publishedAt).toBeUndefined();
    });

    it('merges and answers the id that became an alias; 409 is already decided', async () => {
      let status = 200;
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        return status === 204
          ? new Response(null, { status })
          : Response.json({ survivorPostingId: 'a', aliasPostingId: 'b' }, { status });
      });
      const api = new HttpFunnelApi('http://api', () => 'tok');

      expect(await api.decideDuplicate('c1', 'merge')).toEqual({
        kind: 'merged',
        aliasPostingId: 'b',
      });
      expect(calls.at(-1)!.url).toBe('http://api/v1/duplicate-candidates/c1/merge');
      expect(calls.at(-1)!.init!.method).toBe('POST');
      status = 204;
      expect(await api.decideDuplicate('c1', 'distinct')).toEqual({ kind: 'distinct' });
      expect(calls.at(-1)!.url).toBe('http://api/v1/duplicate-candidates/c1/distinct');
      status = 409;
      expect(await api.decideDuplicate('c1', 'merge')).toEqual({ kind: 'alreadyDecided' });
    });
  });

  it('reads the Transitions oldest first, with Statuses, Actor, reason and voided', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({
        items: [
          {
            id: 't2',
            fromStatus: 'Applied',
            toStatus: 'Discarded',
            discardReason: 'NoResponse',
            occurredAt: '2026-12-05T10:00:00Z',
            actor: 'System',
            voided: true,
          },
          {
            id: 't1',
            fromStatus: 'ToApply',
            toStatus: 'Applied',
            discardReason: null,
            occurredAt: '2026-12-02T10:00:00Z',
            actor: 'Owner',
            voided: false,
          },
        ],
      }),
    );
    const api = new HttpFunnelApi('http://api', () => 'tok');

    expect(await api.getTransitions(opportunity.id)).toEqual([
      {
        id: 't1',
        from: 'toApply',
        to: 'applied',
        at: '2026-12-02T10:00:00Z',
        actor: 'owner',
        discardReason: undefined,
        voided: false,
      },
      {
        id: 't2',
        from: 'applied',
        to: 'discarded',
        at: '2026-12-05T10:00:00Z',
        actor: 'system',
        discardReason: 'noResponse',
        voided: true,
      },
    ]);
  });

  it('reads the Posting Snapshot, and no fit score as no assessment rather than 0', async () => {
    const api = new HttpFunnelApi('http://api', () => 'tok');

    const [job] = await api.getJobs();

    expect(job).toMatchObject({
      fit: null,
      terms: ['C#'],
      workMode: 'hybrid',
      level: 'Pleno',
      international: true,
      salaryText: 'R$ 12 mil',
      publishedAt: '2026-11-30',
    });
  });

  it('asks the API for the work modes, the search and the order', async () => {
    const api = new HttpFunnelApi('http://api', () => 'tok');

    await api.getJobs({ workModes: ['remote', 'onSite'], search: ' sao paulo ', sort: 'fit' });

    const url = new URL(calls[0].url);
    expect(url.pathname).toBe('/v1/opportunities');
    expect(url.searchParams.getAll('workMode')).toEqual(['Remote', 'OnSite']);
    expect(url.searchParams.get('search')).toBe('sao paulo');
    expect(url.searchParams.get('sort')).toBe('Fit');
  });

  it('asks for the most recent first by default, without empty filters', async () => {
    const api = new HttpFunnelApi('http://api', () => 'tok');

    await api.getJobs({ workModes: [], search: '', sort: 'recent' });

    expect(calls[0].url).toBe('http://api/v1/opportunities?sort=Recent');
  });

  describe('the dashboard', () => {
    it('reads the summary from the Dashboard service and maps it to the overview', async () => {
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        return Response.json({
          computedAt: '2026-12-27T08:00:00Z',
          periodDays: 30,
          applications: 4,
          previousApplications: 6,
          responseWindowDays: 14,
          responseRate: null,
          conversion: [
            { status: 'New', reached: 10, toNext: 0.5, averageDays: 1.26 },
            { status: 'Accepted', reached: 0, toNext: null, averageDays: null },
          ],
          responseByChannel: [{ channel: 'LinkedIn', applied: 4, responses: 1, rate: 0.25 }],
          fit: { advanced: 83.6, advancedCount: 3, discarded: null, discardedCount: 0 },
          newPerDay: [{ date: '2026-12-26', automatedSearch: 3, emailAlert: 1, manual: 0 }],
          coverage: [
            { termId: 't1', name: '.NET', category: 'Language', coverage: 'Have', postings: 9 },
            { termId: 't2', name: 'Kafka', category: 'Tool', coverage: 'Unconfirmed', postings: 2 },
          ],
        });
      });
      const api = new HttpFunnelApi('http://api', () => null);

      const metrics = await api.getDashboard();

      expect(calls[0].url).toBe('http://api/v1/dashboard/summary');
      expect(calls[0].init!.headers).toEqual({});
      expect(metrics.conversion).toEqual([
        { stage: 'new', reached: 10, avgDays: 1.3, toNext: 0.5 },
        { stage: 'accepted', reached: 0, avgDays: undefined, toNext: undefined },
      ]);
      expect(metrics.responseRate).toBeNull();
      expect(metrics.fit).toEqual({ advanced: 84, discarded: null });
      expect(metrics.coverage).toEqual([
        { term: '.NET', level: 'has', postings: 9 },
        { term: 'Kafka', level: 'toConfirm', postings: 2 },
      ]);
      expect(metrics.responseByChannel[0].responses).toBe(1);
    });
  });

  describe('curation', () => {
    it("reads the suggestions and the terms from Catalog in the board's words", async () => {
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        if (url.endsWith('/suggestions'))
          return Response.json({
            items: [
              {
                kind: 'Term',
                rawValue: 'Dot Net',
                occurrences: 3,
                suggestedTargetId: 't1',
                suggestedTargetName: '.NET',
                suggestedNewName: null,
              },
              {
                kind: 'Channel',
                rawValue: 'remotar',
                occurrences: 1,
                suggestedTargetId: null,
                suggestedTargetName: null,
                suggestedNewName: null,
              },
            ],
          });
        return Response.json({
          items: [
            {
              id: 't1',
              name: '.NET',
              category: 'Platform',
              spellings: ['dotnet'],
              coverage: 'Unconfirmed',
              evidence: '',
              postings: 5,
              updatedAt: '2026-12-27T08:00:00Z',
            },
          ],
        });
      });
      const api = new HttpFunnelApi('http://api', () => 'tok');

      expect(await api.getSuggestions()).toEqual([
        {
          kind: 'term',
          rawValue: 'Dot Net',
          occurrences: 3,
          suggestedTarget: { id: 't1', name: '.NET' },
          suggestedNewName: undefined,
        },
        {
          kind: 'channel',
          rawValue: 'remotar',
          occurrences: 1,
          suggestedTarget: undefined,
          suggestedNewName: undefined,
        },
      ]);
      const [term] = await api.getTerms();
      expect(term).toMatchObject({ id: 't1', coverage: 'toConfirm', postings: 5 });
      expect(calls.map((call) => call.url)).toEqual([
        'http://api/v1/taxonomy/suggestions',
        'http://api/v1/taxonomy/terms',
      ]);
    });

    it('sends each decision as Catalog reads it and answers its refusals', async () => {
      let status = 200;
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        return Response.json({ id: 't1', recataloged: 2 }, { status });
      });
      const api = new HttpFunnelApi('http://api', () => 'tok');
      const body = () => JSON.parse(String(calls.at(-1)!.init!.body));

      expect(
        await api.decideSuggestion(
          { kind: 'term', rawValue: 'Dot Net' },
          { action: 'map', targetId: 't1' },
        ),
      ).toBe('done');
      expect(calls.at(-1)!.url).toBe('http://api/v1/taxonomy/suggestions/decision');
      expect(body()).toEqual({
        kind: 'Term',
        rawValue: 'Dot Net',
        action: 'Map',
        targetId: 't1',
        name: null,
      });
      await api.decideSuggestion(
        { kind: 'channel', rawValue: 'remotar' },
        { action: 'approve', name: 'Remotar' },
      );
      expect(body()).toMatchObject({
        kind: 'Channel',
        action: 'Approve',
        name: 'Remotar',
        targetId: null,
      });

      expect(await api.setCoverage('t 1', 'has', 'Eight years')).toBe('done');
      expect(calls.at(-1)!.url).toBe('http://api/v1/taxonomy/terms/t%201/coverage');
      expect(calls.at(-1)!.init!.method).toBe('PUT');
      expect(body()).toEqual({ coverage: 'Have', evidence: 'Eight years' });

      status = 409;
      expect(await api.mergeTerms('t2', 't1')).toBe('conflict');
      expect(calls.at(-1)!.url).toBe('http://api/v1/taxonomy/terms/t2/merge');
      expect(body()).toEqual({ intoTermId: 't1' });
      status = 404;
      expect(
        await api.decideSuggestion({ kind: 'term', rawValue: 'x' }, { action: 'ignore' }),
      ).toBe('notFound');
      status = 400;
      expect(await api.mergeTerms('t2', 't2')).toBe('invalid');
      status = 500;
      await expect(api.mergeTerms('t2', 't1')).rejects.toBeInstanceOf(FunnelApiError);
    });
  });
});
