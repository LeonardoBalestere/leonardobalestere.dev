import { TestBed } from '@angular/core/testing';
import { FunnelStore, daysInStage } from './funnel-store';
import { Job } from '../funnel.models';
import { FUNNEL_API, FunnelApi } from './funnel-api';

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
