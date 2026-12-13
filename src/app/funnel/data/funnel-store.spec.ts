import { TestBed } from '@angular/core/testing';
import { FunnelStore, daysInStage } from './funnel-store';
import { Job } from '../funnel.models';
import { FUNNEL_API, FunnelApi, FunnelApiError } from './funnel-api';

describe('FunnelStore', () => {
  let store: FunnelStore;

  beforeEach(async () => {
    store = TestBed.inject(FunnelStore);
    await store.load();
  });

  it('loads the sample jobs and summary in demo mode', () => {
    expect(store.jobs().length).toBeGreaterThan(0);
    expect(store.summary()).not.toBeNull();
  });

  it('moves a job and records the transition', async () => {
    const job = store.jobs().find((j) => j.stage === 'new')!;
    await store.move(job.id, 'toApply');

    const moved = store.jobs().find((j) => j.id === job.id)!;
    expect(moved.stage).toBe('toApply');
    expect(moved.history.at(-1)?.stage).toBe('toApply');
    expect(moved.history.length).toBe(job.history.length + 1);
  });

  it('requires a reason to discard', async () => {
    const job = store.jobs().find((j) => j.stage === 'new')!;
    await expect(store.move(job.id, 'discarded')).rejects.toThrow();

    await store.move(job.id, 'discarded', 'notInterested');
    const discarded = store.jobs().find((j) => j.id === job.id)!;
    expect(discarded.stage).toBe('discarded');
    expect(discarded.discardReason).toBe('notInterested');
  });

  it('flags applied jobs past the return deadline as late', () => {
    const late = store.lateJobs();
    expect(late.length).toBeGreaterThan(0);
    for (const job of late) {
      expect(job.stage).toBe('applied');
      expect(daysInStage(job)).toBeGreaterThan(store.returnDays());
    }
  });

  it('reads notes when an Opportunity is opened, then saves them', async () => {
    const job = store.jobs()[0];
    expect(store.notes()[job.id]).toBeUndefined();

    await store.openNotes(job.id);
    expect(store.notes()[job.id]?.status).toBe('loaded');

    await store.saveNotes(job.id, 'Falar com a recrutadora');
    expect(store.notes()[job.id]).toEqual({ status: 'loaded', text: 'Falar com a recrutadora' });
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
    title: 'Backend',
    company: 'Acme',
    location: 'Remoto',
    url: 'https://example.com',
    fit: 80,
    fitReason: '',
    channel: 'LinkedIn',
    origin: 'manual',
    requiredTerms: [],
    niceToHaveTerms: [],
    stage: 'toApply',
    history: [
      { stage: 'new', at: '2026-12-01T10:00:00Z' },
      { stage: 'toApply', at: '2026-12-02T10:00:00Z' },
    ],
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
  it('reloads the list, in one request, after adding a posting', async () => {
    const getJobs = vi.fn(async () => []);
    TestBed.overrideProvider(FUNNEL_API, {
      useValue: {
        getJobs,
        getSummary: async () => null,
        registerPosting: async () => ({ kind: 'created', id: 'x' }),
      } as unknown as FunnelApi,
    });
    const store = TestBed.inject(FunnelStore);

    const result = await store.register({
      title: 't',
      company: 'c',
      url: 'https://example.com',
      workMode: 'remote',
    });

    expect(result).toEqual({ kind: 'created', id: 'x' });
    expect(getJobs).toHaveBeenCalledTimes(1);
  });
});
