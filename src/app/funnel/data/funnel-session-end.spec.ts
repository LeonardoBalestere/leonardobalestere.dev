import { TestBed } from '@angular/core/testing';
import { FUNNEL_API, FunnelApiError } from './funnel-api';
import { FunnelSession } from './funnel-session';
import { FunnelStore } from './funnel-store';
import { aJob, fakeFunnelApi } from './funnel-testing';

describe("The owner's session ending", () => {
  const signIn = (expiresInMs: number) =>
    sessionStorage.setItem(
      'funnel.accessToken',
      JSON.stringify({ token: 'tok', expiresAt: Date.now() + expiresInMs }),
    );

  afterEach(() => {
    sessionStorage.clear();
    vi.useRealTimers();
  });

  it('stops sending edits once the token expires, and says the session ended', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    signIn(60 * 60 * 1000);
    const moveJob = vi.fn();
    TestBed.overrideProvider(FUNNEL_API, {
      useValue: fakeFunnelApi([aJob({ stage: 'toApply' })], { moveJob }),
    });
    const store = TestBed.inject(FunnelStore);
    await store.load();
    expect(store.readOnly()).toBe(false);

    vi.setSystemTime(Date.now() + 61 * 60 * 1000);
    const outcome = await store.move('1', 'applied');

    expect(moveJob).not.toHaveBeenCalled();
    expect(outcome).toEqual({ kind: 'sessionEnded' });
    expect(store.sessionEnded()).toBe(true);
    expect(store.readOnly()).toBe(true);
    expect(store.jobs()[0].stage).toBe('toApply');
  });

  it('ends the session on a 401 from the API', async () => {
    signIn(60_000);
    TestBed.overrideProvider(FUNNEL_API, {
      useValue: fakeFunnelApi([aJob({ stage: 'toApply' })], {
        moveJob: () => Promise.reject(new FunnelApiError(401, null, '401')),
      }),
    });
    const store = TestBed.inject(FunnelStore);
    await store.load();

    expect(await store.move('1', 'applied')).toEqual({ kind: 'sessionEnded' });

    expect(store.sessionEnded()).toBe(true);
    expect(TestBed.inject(FunnelSession).ended).toBe(true);
    expect(TestBed.inject(FunnelSession).signedIn).toBe(false);
  });

  it('says the session ended on a reload after expiry, instead of showing the demonstration', async () => {
    signIn(-1000);
    const getJobs = vi.fn(async () => []);
    TestBed.overrideProvider(FUNNEL_API, { useValue: fakeFunnelApi([], { getJobs }) });
    const store = TestBed.inject(FunnelStore);

    await store.load();

    expect(store.loadError()).toBe('sessionEnded');
    expect(getJobs).not.toHaveBeenCalled();
  });

  it('says the account has no funnel on a 403 for a signed-in user', async () => {
    signIn(60_000);
    TestBed.overrideProvider(FUNNEL_API, {
      useValue: fakeFunnelApi([], {
        getJobs: () => Promise.reject(new FunnelApiError(403, null, '403')),
      }),
    });
    const store = TestBed.inject(FunnelStore);

    await store.load();

    expect(store.loadError()).toBe('noFunnel');
  });

  it('still shows a visitor the demonstration after signing out', async () => {
    signIn(60_000);
    new FunnelSession().signOut();
    TestBed.overrideProvider(FUNNEL_API, { useValue: fakeFunnelApi([aJob()]) });
    const store = TestBed.inject(FunnelStore);

    await store.load();

    expect(store.loadError()).toBeNull();
    expect(store.demo).toBe(true);
  });
});
