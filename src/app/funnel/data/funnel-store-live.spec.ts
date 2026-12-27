import { TestBed } from '@angular/core/testing';
import { FunnelStore } from './funnel-store';
import { FUNNEL_API, FunnelApiError } from './funnel-api';
import { FUNNEL_LIVE } from './funnel-live';
import { aJob, fakeFunnelApi, fakeLive } from './funnel-testing';
import { Job } from '../funnel.models';

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

describe('FunnelStore live board', () => {
  let jobs: Job[];
  let live: ReturnType<typeof fakeLive>;
  let reads: number;
  let failing: boolean;
  let store: FunnelStore;

  beforeEach(async () => {
    jobs = [aJob({ id: 'old' })];
    reads = 0;
    failing = false;
    live = fakeLive();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: FUNNEL_API,
          useValue: fakeFunnelApi([], {
            getJobs: async () => {
              reads++;
              if (failing) throw new FunnelApiError(0, null, 'offline');
              return jobs.map((job) => ({ ...job }));
            },
          }),
        },
        { provide: FUNNEL_LIVE, useValue: live.live },
      ],
    });
    store = TestBed.inject(FunnelStore);
    store.liveWaits = { batchMs: 5, highlightMs: 40 };
    await store.load();
  });

  it('connects once the board is loaded', async () => {
    await store.load();
    expect(live.connected).toBe(true);
  });

  it('reloads the list once for a burst of new Opportunities and highlights them for a while', async () => {
    jobs = [aJob({ id: 'a' }), aJob({ id: 'b' }), ...jobs];
    const before = reads;

    live.created('a');
    live.created('b');
    await wait(20);

    expect(reads - before).toBe(1);
    expect(store.jobs().map((job) => job.id)).toEqual(['a', 'b', 'old']);
    expect([...store.arrived()]).toEqual(['a', 'b']);
    expect(store.arrival()).toEqual({ count: 2, seq: 1 });

    await wait(60);
    expect(store.arrived().size).toBe(0);
  });

  it('keeps the board as it was when the reload fails', async () => {
    failing = true;

    live.created('a');
    await wait(20);

    expect(store.jobs().map((job) => job.id)).toEqual(['old']);
    expect(store.arrival()).toBeNull();
  });

  it('reloads the list when the connection comes back', async () => {
    jobs = [aJob({ id: 'missed' }), ...jobs];

    live.reconnected();
    await wait();

    expect(store.jobs().map((job) => job.id)).toEqual(['missed', 'old']);
    expect(store.arrival()).toBeNull();
  });
});
