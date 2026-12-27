import { TestBed } from '@angular/core/testing';
import { Duplicates } from './duplicates';
import { FUNNEL_API, FunnelApi } from '../data/funnel-api';
import { FunnelStore } from '../data/funnel-store';
import { aJob, fakeFunnelApi } from '../data/funnel-testing';
import { DuplicateCandidate, DuplicatePosting } from '../funnel.models';

describe('Duplicates', () => {
  afterEach(() => sessionStorage.clear());

  function signIn() {
    sessionStorage.setItem(
      'funnel.accessToken',
      JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }),
    );
  }

  const posting = (postingId: string, url: string): DuplicatePosting => ({
    postingId,
    title: 'Backend Engineer',
    company: 'Acme',
    url,
    location: 'Lisboa',
    workMode: 'remote',
    level: 'Sênior',
    channel: 'LinkedIn',
    origin: 'automatedSearch',
    catalogedAt: '2026-12-20T10:00:00Z',
  });
  const candidate: DuplicateCandidate = {
    id: 'c1',
    detectedAt: '2026-12-26T10:00:00Z',
    existing: posting('p-old', 'https://jobs.example/old'),
    new: posting('p-alias', 'https://jobs.example/new'),
  };

  async function render(api: FunnelApi) {
    TestBed.configureTestingModule({
      imports: [Duplicates],
      providers: [{ provide: FUNNEL_API, useValue: api }],
    });
    const store = TestBed.inject(FunnelStore);
    store.registrationWaits = [0];
    const fixture = TestBed.createComponent(Duplicates);
    await store.loadDuplicates();
    fixture.detectChanges();
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement, store };
  }

  const buttons = (root: HTMLElement) => [
    ...root.querySelectorAll<HTMLButtonElement>('.actions button'),
  ];

  it('shows each pending pair side by side with both links', async () => {
    signIn();
    const { root } = await render(fakeFunnelApi([], { getDuplicates: async () => [candidate] }));

    const sides = root.querySelectorAll('.side');
    expect(sides.length).toBe(2);
    const links = [...root.querySelectorAll<HTMLAnchorElement>('.side a')].map((a) => a.href);
    expect(links).toEqual(['https://jobs.example/old', 'https://jobs.example/new']);
    expect(buttons(root).every((button) => !button.disabled)).toBe(true);
  });

  it('merges, takes the pair off the list and reloads the board', async () => {
    signIn();
    const decideDuplicate = vi.fn<FunnelApi['decideDuplicate']>(async () => ({
      kind: 'merged',
      aliasPostingId: 'p-alias',
    }));
    const discarded = aJob({
      id: 'o2',
      postingId: 'p-alias',
      stage: 'discarded',
      discardReason: 'duplicate',
    });
    const getJobs = vi.fn(async () => [discarded]);
    const { fixture, root, store } = await render(
      fakeFunnelApi([discarded], {
        getDuplicates: async () => [candidate],
        decideDuplicate,
        getJobs,
      }),
    );

    buttons(root)[0].click();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 10));
    fixture.detectChanges();

    expect(decideDuplicate).toHaveBeenCalledWith('c1', 'merge');
    expect(root.querySelectorAll('.pair').length).toBe(0);
    expect(getJobs).toHaveBeenCalled();
    expect(store.jobs()[0].discardReason).toBe('duplicate');
    expect(root.querySelector('.notice')!.textContent).not.toBe('');
  });

  it('marks a pair distinct', async () => {
    signIn();
    const decideDuplicate = vi.fn<FunnelApi['decideDuplicate']>(async () => ({ kind: 'distinct' }));
    const { fixture, root } = await render(
      fakeFunnelApi([], { getDuplicates: async () => [candidate], decideDuplicate }),
    );

    buttons(root)[1].click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(decideDuplicate).toHaveBeenCalledWith('c1', 'distinct');
    expect(root.querySelectorAll('.pair').length).toBe(0);
  });

  it('is read-only in the demonstration', async () => {
    const { root } = await render(fakeFunnelApi([], { getDuplicates: async () => [candidate] }));

    expect(buttons(root).length).toBe(2);
    expect(buttons(root).every((button) => button.disabled)).toBe(true);
  });

  it('offers to try again when the list cannot be read', async () => {
    signIn();
    const { root } = await render(
      fakeFunnelApi([], {
        getDuplicates: async () => {
          throw new Error('down');
        },
      }),
    );

    expect(root.querySelector('[role="alert"] button')).not.toBeNull();
  });
});
