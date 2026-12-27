import { TestBed } from '@angular/core/testing';
import { FunnelStore, daysInStage } from './funnel-store';
import { Job } from '../funnel.models';
import { FUNNEL_API, FunnelApi, FunnelApiError } from './funnel-api';
import { aJob, fakeFunnelApi } from './funnel-testing';

describe('FunnelStore', () => {
  let store: FunnelStore;

  beforeEach(async () => {
    TestBed.overrideProvider(FUNNEL_API, {
      useValue: fakeFunnelApi([
        aJob({ id: 'n', stage: 'new' }),
        aJob({ id: 'late', stage: 'applied', daysAgo: 20, followUpDue: true }),
        aJob({ id: 'recent', stage: 'applied', daysAgo: 1 }),
        aJob({ id: 'interviewing', stage: 'interview', daysAgo: 9, followUpDue: true }),
      ]),
    });
    store = TestBed.inject(FunnelStore);
    await store.load();
  });

  it('loads the list and the summary', () => {
    expect(store.jobs().map((job) => job.id)).toEqual(['n', 'late', 'recent', 'interviewing']);
    expect(store.summary()).not.toBeNull();
    expect(store.loadError()).toBeNull();
  });

  it('moves a job and records the transition', async () => {
    await store.move('n', 'toApply');

    const moved = store.jobs().find((j) => j.id === 'n')!;
    expect(moved.stage).toBe('toApply');
    expect(moved.history.at(-1)?.stage).toBe('toApply');
    expect(moved.history.length).toBe(2);
  });

  it('requires a reason to discard', async () => {
    await expect(store.move('n', 'discarded')).rejects.toThrow();

    await store.move('n', 'discarded', 'notInterested');
    const discarded = store.jobs().find((j) => j.id === 'n')!;
    expect(discarded.stage).toBe('discarded');
    expect(discarded.discardReason).toBe('notInterested');
  });

  it('flags as late exactly the jobs the API says are due for a follow-up, interviews too', () => {
    expect(store.lateJobs().map((job) => job.id)).toEqual(['late', 'interviewing']);
    expect(store.isLate(store.jobs().find((job) => job.id === 'recent')!)).toBe(false);
  });

  it('records a follow-up and the card stops being due without reloading', async () => {
    await store.followUp('late');

    const card = store.jobs().find((job) => job.id === 'late')!;
    expect(card.followUpDue).toBe(false);
    expect(card.lastFollowUpAt).toBeDefined();
    expect(Date.parse(card.followUpDueAt!)).toBeGreaterThan(Date.now());
    expect(store.lateJobs().map((job) => job.id)).toEqual(['interviewing']);
  });

  it('reads notes when an Opportunity is opened, then saves them', async () => {
    expect(store.notes()['n']).toBeUndefined();

    await store.openNotes('n');
    expect(store.notes()['n']?.status).toBe('loaded');

    await store.saveNotes('n', 'Falar com a recrutadora');
    expect(store.notes()['n']).toEqual({ status: 'loaded', text: 'Falar com a recrutadora' });
  });
});

describe('FunnelStore load failures', () => {
  function storeFailingWith(status: number) {
    const getJobs = vi
      .fn()
      .mockRejectedValueOnce(new FunnelApiError(status, null, String(status)))
      .mockResolvedValue([aJob()]);
    TestBed.overrideProvider(FUNNEL_API, { useValue: fakeFunnelApi([], { getJobs }) });
    return TestBed.inject(FunnelStore);
  }

  it('asks the visitor to wait on 429, and loads on retry', async () => {
    const store = storeFailingWith(429);

    await store.load();
    expect(store.loadError()).toBe('rateLimited');

    await store.load();
    expect(store.loadError()).toBeNull();
    expect(store.jobs().length).toBe(1);
  });

  it('says the API is unavailable when it cannot be reached', async () => {
    const store = storeFailingWith(0);

    await store.load();

    expect(store.loadError()).toBe('unavailable');
  });
});

describe('FunnelStore read-only demonstration', () => {
  afterEach(() => sessionStorage.clear());

  it('is read-only without sign-in and writable for the owner', () => {
    expect(TestBed.inject(FunnelStore).readOnly()).toBe(true);

    TestBed.resetTestingModule();
    sessionStorage.setItem(
      'funnel.accessToken',
      JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }),
    );
    TestBed.overrideProvider(FUNNEL_API, { useValue: fakeFunnelApi() });
    expect(TestBed.inject(FunnelStore).readOnly()).toBe(false);
  });
});

describe('FunnelStore notes', () => {
  function storeWith(getNotes: () => Promise<string>, saveNotes = vi.fn()) {
    TestBed.overrideProvider(FUNNEL_API, {
      useValue: {
        getJobs: async () => [],
        getSummary: async () => null,
        moveJob: async () => undefined,
        getNotes,
        saveNotes,
      } as unknown as FunnelApi,
    });
    return TestBed.inject(FunnelStore);
  }

  it('shows loading until the notes arrive', async () => {
    let resolve!: (notes: string) => void;
    const store = storeWith(() => new Promise((r) => (resolve = r)));

    const opening = store.openNotes('1');
    expect(store.notes()['1']).toEqual({ status: 'loading' });
    resolve('oi');
    await opening;

    expect(store.notes()['1']).toEqual({ status: 'loaded', text: 'oi' });
  });

  it('marks a failed read, refuses to save over it, and reads again on retry', async () => {
    const getNotes = vi.fn().mockRejectedValueOnce(new Error('503')).mockResolvedValue('oi');
    const saveNotes = vi.fn();
    const store = storeWith(getNotes, saveNotes);

    await store.openNotes('1');
    expect(store.notes()['1']).toEqual({ status: 'failed' });
    await expect(store.saveNotes('1', 'novo')).rejects.toThrow();
    expect(saveNotes).not.toHaveBeenCalled();

    await store.openNotes('1');
    expect(store.notes()['1']).toEqual({ status: 'loaded', text: 'oi' });
  });
});

describe('daysInStage', () => {
  it('counts whole days since the last transition', () => {
    const now = Date.parse('2026-11-16T12:00:00Z');
    const job = { history: [{ stage: 'applied', at: '2026-11-06T09:00:00Z' }] } as Job;
    expect(daysInStage(job, now)).toBe(10);
  });
});

describe('FunnelStore Status changes', () => {
  const job: Job = {
    id: '1',
    postingId: 'p1',
    title: 'Backend',
    company: 'Acme',
    location: 'Remoto',
    url: 'https://example.com',
    fit: 80,
    fitReason: '',
    channel: 'LinkedIn',
    origin: 'manual',
    terms: [],
    workMode: 'remote',
    level: '',
    international: false,
    salaryText: '',
    stage: 'toApply',
    createdAt: '2026-12-01T10:00:00Z',
    history: [
      { stage: 'new', at: '2026-12-01T10:00:00Z' },
      { stage: 'toApply', at: '2026-12-02T10:00:00Z' },
    ],
    followUpDue: false,
  };

  function storeWith(moveJob: FunnelApi['moveJob'], getJobs = vi.fn(async () => [job])) {
    TestBed.overrideProvider(FUNNEL_API, {
      useValue: {
        getJobs,
        getSummary: async () => null,
        moveJob,
        getNotes: async () => '',
        saveNotes: async () => undefined,
      } as unknown as FunnelApi,
    });
    return TestBed.inject(FunnelStore);
  }

  const refusal = (status: number, detail?: string) =>
    new FunnelApiError(status, detail ? { detail } : null, String(status));

  it('shows what the API accepted', async () => {
    const store = storeWith(async () => ({
      stage: 'applied',
      appliedAt: '2026-12-03T09:00:00Z',
    }));
    await store.load();

    expect(await store.move('1', 'applied')).toEqual({ kind: 'moved' });

    const moved = store.jobs()[0];
    expect(moved.stage).toBe('applied');
    expect(moved.appliedAt).toBe('2026-12-03T09:00:00Z');
    expect(moved.history.at(-1)?.stage).toBe('applied');
  });

  it('takes whether the card is due for a follow-up from the answer', async () => {
    const store = storeWith(async () => ({
      stage: 'applied',
      appliedAt: '2026-12-02T10:00:00Z',
      statusEnteredAt: '2026-12-02T10:00:00Z',
      followUpDue: true,
      followUpDueAt: '2026-12-09T10:00:00Z',
    }));
    await store.load();

    await store.move('1', 'applied');

    const moved = store.jobs()[0];
    expect(moved.followUpDue).toBe(true);
    expect(moved.followUpDueAt).toBe('2026-12-09T10:00:00Z');
    expect(moved.history.at(-1)).toEqual({ stage: 'applied', at: '2026-12-02T10:00:00Z' });
    expect(store.lateJobs()).toHaveLength(1);
  });

  it('reloads the board on 409', async () => {
    const elsewhere = { ...job, stage: 'interview' as const };
    const getJobs = vi.fn().mockResolvedValueOnce([job]).mockResolvedValueOnce([elsewhere]);
    const store = storeWith(() => Promise.reject(refusal(409)), getJobs);
    await store.load();

    expect(await store.move('1', 'applied')).toEqual({ kind: 'changedElsewhere' });

    expect(getJobs).toHaveBeenCalledTimes(2);
    expect(store.jobs()[0].stage).toBe('interview');
  });

  it('puts the card back and gives the reason on 422', async () => {
    const store = storeWith(() => Promise.reject(refusal(422, 'Not allowed.')));
    await store.load();

    expect(await store.move('1', 'offer')).toEqual({ kind: 'refused', reason: 'Not allowed.' });

    expect(store.jobs()[0]).toEqual(job);
  });

  it.each([400, 403, 404, 429, 0])('puts the card back on %i', async (status) => {
    const store = storeWith(() => Promise.reject(refusal(status)));
    await store.load();

    expect(await store.move('1', 'discarded', 'duplicate')).toEqual({ kind: 'failed' });

    expect(store.jobs()[0]).toEqual(job);
  });
});

describe('FunnelStore notes saves', () => {
  function storeWith(saveNotes: FunnelApi['saveNotes']) {
    TestBed.overrideProvider(FUNNEL_API, {
      useValue: {
        getJobs: async () => [],
        getSummary: async () => null,
        moveJob: async () => ({ stage: 'new' }),
        getNotes: async () => 'antes',
        saveNotes,
      } as unknown as FunnelApi,
    });
    return TestBed.inject(FunnelStore);
  }

  it('keeps the typed text, marked unsaved, when the save fails, and saves it on retry', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('503')).mockResolvedValue(undefined);
    const store = storeWith(save);
    await store.openNotes('1');

    expect(await store.saveNotes('1', 'depois')).toBe(false);
    expect(store.notes()['1']).toEqual({ status: 'loaded', text: 'depois', unsaved: true });

    expect(await store.saveNotes('1', 'depois')).toBe(true);
    expect(store.notes()['1']).toEqual({ status: 'loaded', text: 'depois' });
  });
});

describe('FunnelStore registration', () => {
  const posting = {
    title: 't',
    company: 'c',
    url: 'https://example.com',
    workMode: 'remote' as const,
  };
  const recent = () => aJob({ id: 'opp', postingId: 'p-new', createdAt: new Date().toISOString() });

  function storeWith(api: Partial<FunnelApi>) {
    TestBed.overrideProvider(FUNNEL_API, {
      useValue: { getJobs: async () => [], getSummary: async () => null, ...api } as FunnelApi,
    });
    const store = TestBed.inject(FunnelStore);
    store.registrationWaits = [0, 0, 0];
    return store;
  }

  it('waits for the Opportunity of the posting Catalog registered, then reloads the list', async () => {
    const findByPosting = vi
      .fn<FunnelApi['findByPosting']>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(recent());
    const getJobs = vi.fn(async () => [recent()]);
    const store = storeWith({
      registerPosting: async () => ({ kind: 'created', postingId: 'p-new' }),
      findByPosting,
      getJobs,
    });

    expect(await store.register(posting)).toEqual({ kind: 'created', id: 'opp' });
    expect(findByPosting).toHaveBeenCalledTimes(2);
    expect(findByPosting).toHaveBeenCalledWith('p-new');
    expect(getJobs).toHaveBeenCalledTimes(1);
    expect(store.jobs().map((job) => job.id)).toEqual(['opp']);
  });

  it('opens the existing Opportunity when Catalog already had the link', async () => {
    const store = storeWith({
      registerPosting: async () => ({ kind: 'existing', postingId: 'p-new' }),
      findByPosting: async () => recent(),
    });

    expect(await store.register(posting)).toEqual({ kind: 'existing', id: 'opp' });
  });

  it('takes an Opportunity much older than the registration as existing', async () => {
    const old = aJob({ id: 'old', postingId: 'p-new', createdAt: '2026-12-01T10:00:00Z' });
    const store = storeWith({
      registerPosting: async () => ({ kind: 'created', postingId: 'p-new' }),
      findByPosting: async () => old,
    });

    expect(await store.register(posting)).toEqual({ kind: 'existing', id: 'old' });
  });

  it('answers pending when the Opportunity does not arrive in time', async () => {
    const findByPosting = vi.fn(async () => null);
    const store = storeWith({
      registerPosting: async () => ({ kind: 'created', postingId: 'p-new' }),
      findByPosting,
    });

    expect(await store.register(posting)).toEqual({ kind: 'pending' });
    expect(findByPosting).toHaveBeenCalledTimes(3);
  });

  it('answers the errors by field and does not wait', async () => {
    const findByPosting = vi.fn(async () => null);
    const store = storeWith({
      registerPosting: async () => ({ kind: 'invalid', errors: { url: ['bad'] } }),
      findByPosting,
    });

    expect(await store.register(posting)).toEqual({ kind: 'invalid', errors: { url: ['bad'] } });
    expect(findByPosting).not.toHaveBeenCalled();
  });
});

describe('FunnelStore history', () => {
  const transition = {
    id: 't1',
    from: 'toApply' as const,
    to: 'applied' as const,
    at: '2026-12-02T10:00:00Z',
    actor: 'owner' as const,
    voided: false,
  };

  it('reads the history on open, and again after a Status change', async () => {
    const getTransitions = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([transition]);
    TestBed.overrideProvider(FUNNEL_API, {
      useValue: fakeFunnelApi([aJob({ stage: 'toApply' })], { getTransitions }),
    });
    const store = TestBed.inject(FunnelStore);
    await store.load();

    await store.openHistory('1');
    expect(store.histories()['1']).toEqual({ status: 'loaded', transitions: [] });

    await store.move('1', 'applied');
    await vi.waitFor(() =>
      expect(store.histories()['1']).toEqual({ status: 'loaded', transitions: [transition] }),
    );
  });

  it('marks a failed history read instead of an empty history', async () => {
    TestBed.overrideProvider(FUNNEL_API, {
      useValue: fakeFunnelApi([aJob()], { getTransitions: () => Promise.reject(new Error('x')) }),
    });
    const store = TestBed.inject(FunnelStore);

    await store.openHistory('1');

    expect(store.histories()['1']).toEqual({ status: 'failed' });
  });
});

describe('FunnelStore follow-ups', () => {
  it('gives the reason when the funnel refuses a follow-up, and keeps the card as it was', async () => {
    const due = aJob({ id: 'x', stage: 'applied', followUpDue: true });
    TestBed.overrideProvider(FUNNEL_API, {
      useValue: fakeFunnelApi([due], {
        recordFollowUp: () =>
          Promise.reject(new FunnelApiError(422, { detail: 'Not in Applied.' }, '422')),
      }),
    });
    const store = TestBed.inject(FunnelStore);
    await store.load();

    expect(await store.followUp('x')).toEqual({ kind: 'refused', reason: 'Not in Applied.' });
    expect(store.jobs()[0].followUpDue).toBe(true);
  });

  it('says it failed on any other refusal', async () => {
    TestBed.overrideProvider(FUNNEL_API, {
      useValue: fakeFunnelApi([aJob({ stage: 'applied' })], {
        recordFollowUp: () => Promise.reject(new FunnelApiError(0, null, 'offline')),
      }),
    });
    const store = TestBed.inject(FunnelStore);
    await store.load();

    expect(await store.followUp('1')).toEqual({ kind: 'failed' });
  });
});
