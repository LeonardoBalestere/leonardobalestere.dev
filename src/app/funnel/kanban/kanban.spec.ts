import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Kanban } from './kanban';
import { FUNNEL_API, FunnelApi } from '../data/funnel-api';
import { FunnelStore } from '../data/funnel-store';
import { aJob, fakeFunnelApi, fakeLive } from '../data/funnel-testing';
import { FUNNEL_LIVE } from '../data/funnel-live';
import { Stage } from '../funnel.models';

describe('Kanban', () => {
  afterEach(() => sessionStorage.clear());

  async function render(api: FunnelApi) {
    TestBed.configureTestingModule({
      imports: [Kanban],
      providers: [provideRouter([]), { provide: FUNNEL_API, useValue: api }],
    });
    await TestBed.inject(FunnelStore).load();
    const fixture = TestBed.createComponent(Kanban);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows a visitor the read-only demonstration: no dragging, and says so', async () => {
    const moveJob = vi.fn();
    const root = await render(fakeFunnelApi([aJob()], { moveJob }));

    expect(root.querySelector('[role=note]')!.textContent).toContain('só de leitura');
    expect(root.querySelector('app-job-card')!.getAttribute('draggable')).toBe('false');
  });

  it('shows a visitor which demonstration jobs are due, with no follow-up to record', async () => {
    TestBed.configureTestingModule({
      imports: [Kanban],
      providers: [
        provideRouter([]),
        {
          provide: FUNNEL_API,
          useValue: fakeFunnelApi([aJob({ stage: 'applied', followUpDue: true })]),
        },
      ],
    });
    await TestBed.inject(FunnelStore).load();
    const fixture = TestBed.createComponent(Kanban);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    (root.querySelector('app-job-card article') as HTMLElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(root.querySelector('app-job-card .days.warn')).not.toBeNull();
    expect(root.querySelector('app-job-drawer')).not.toBeNull();
    expect(root.querySelector('app-job-drawer')!.textContent).not.toContain('Fiz follow-up');
  });

  it('lets the signed-in owner drag cards', async () => {
    sessionStorage.setItem(
      'funnel.accessToken',
      JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }),
    );
    const root = await render(fakeFunnelApi([aJob()]));

    expect(root.querySelector('[role=note]')).toBeNull();
    expect(root.querySelector('app-job-card')!.getAttribute('draggable')).toBe('true');
  });

  it('shows "no fit assessment" on a card without a fit score and keeps it under the fit filter', async () => {
    TestBed.configureTestingModule({
      imports: [Kanban],
      providers: [
        provideRouter([]),
        {
          provide: FUNNEL_API,
          useValue: fakeFunnelApi([
            aJob({ id: 'none', fit: null, title: 'Sem fit' }),
            aJob({ id: 'low', fit: 50, title: 'Fit baixo' }),
          ]),
        },
      ],
    });
    await TestBed.inject(FunnelStore).load();
    const fixture = TestBed.createComponent(Kanban);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const select = root.querySelector('select[aria-label=Fit]') as HTMLSelectElement;

    select.value = '80';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const cards = [...root.querySelectorAll('app-job-card')].map((c) => c.textContent!);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toContain('Sem fit');
    expect(cards[0]).toContain('sem avaliação de fit');
  });

  describe('list controls', () => {
    async function renderWith(getJobs: FunnelApi['getJobs']) {
      TestBed.configureTestingModule({
        imports: [Kanban],
        providers: [
          provideRouter([]),
          { provide: FUNNEL_API, useValue: fakeFunnelApi([], { getJobs }) },
        ],
      });
      await TestBed.inject(FunnelStore).load();
      const fixture = TestBed.createComponent(Kanban);
      fixture.detectChanges();
      return { fixture, root: fixture.nativeElement as HTMLElement };
    }

    it('narrows by several work modes through the API', async () => {
      const getJobs = vi.fn(async () => []);
      const { fixture, root } = await renderWith(getJobs);
      const button = (label: string) =>
        [...root.querySelectorAll('.modes button')].find((b) =>
          b.textContent!.includes(label),
        ) as HTMLButtonElement;

      button('Presencial').click();
      await fixture.whenStable();
      button('Remoto').click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(getJobs).toHaveBeenLastCalledWith(
        expect.objectContaining({ workModes: ['remote', 'onSite'] }),
      );
      expect(button('Remoto').getAttribute('aria-pressed')).toBe('true');
    });

    it('asks the API for the fit order', async () => {
      const getJobs = vi.fn(async () => []);
      const { root } = await renderWith(getJobs);
      const sort = root.querySelectorAll('.toolbar select')[2] as HTMLSelectElement;

      sort.value = 'fit';
      sort.dispatchEvent(new Event('change'));

      expect(getJobs).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'fit' }));
    });

    it('sends one search request per pause in typing', async () => {
      vi.useFakeTimers();
      try {
        const getJobs = vi.fn(async () => []);
        const { root } = await renderWith(getJobs);
        getJobs.mockClear();
        const search = root.querySelector('input[type=search]') as HTMLInputElement;

        for (const text of ['s', 'sa', 'sao', 'sao paulo']) {
          search.value = text;
          search.dispatchEvent(new Event('input'));
          vi.advanceTimersByTime(100);
        }
        expect(getJobs).not.toHaveBeenCalled();
        vi.advanceTimersByTime(Kanban.SEARCH_DEBOUNCE_MS);

        expect(getJobs).toHaveBeenCalledTimes(1);
        expect(getJobs).toHaveBeenCalledWith(expect.objectContaining({ search: 'sao paulo' }));
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps the API's order in each column", async () => {
      const { root } = await renderWith(async () => [
        aJob({ id: 'b', title: 'Segunda', fit: 90 }),
        aJob({ id: 'a', title: 'Primeira', fit: 10 }),
      ]);

      const titles = [...root.querySelectorAll('app-job-card h4')].map((h) => h.textContent);
      expect(titles).toEqual(['Segunda', 'Primeira']);
    });
  });

  describe('Corrections and reopening', () => {
    beforeAll(() => {
      HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
        this.open = true;
      };
      HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
        this.open = false;
        this.dispatchEvent(new Event('close'));
      };
    });

    async function renderOwner(
      job = aJob({ stage: 'applied' }),
      overrides: Partial<FunnelApi> = {},
    ) {
      sessionStorage.setItem(
        'funnel.accessToken',
        JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }),
      );
      const moveJob = vi.fn(async (_id: string, stage: Stage) => ({ stage }));
      const transitions = [
        {
          id: 't1',
          from: 'interview' as const,
          to: 'discarded' as const,
          at: '2026-12-03T10:00:00Z',
          actor: 'owner' as const,
          voided: false,
        },
      ];
      TestBed.configureTestingModule({
        imports: [Kanban],
        providers: [
          provideRouter([]),
          {
            provide: FUNNEL_API,
            useValue: fakeFunnelApi([job], {
              moveJob,
              getTransitions: async () => transitions,
              ...overrides,
            }),
          },
        ],
      });
      await TestBed.inject(FunnelStore).load();
      const fixture = TestBed.createComponent(Kanban);
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      (root.querySelector('app-job-card article') as HTMLElement).click();
      await fixture.whenStable();
      fixture.detectChanges();
      return { fixture, root, moveJob };
    }

    function chooseStatus(root: HTMLElement, stage: Stage) {
      const select = root.querySelector('app-job-drawer select') as HTMLSelectElement;
      select.value = stage;
      select.dispatchEvent(new Event('change'));
    }

    it('asks before a Correction, and cancelling changes nothing', async () => {
      const { fixture, root, moveJob } = await renderOwner();

      chooseStatus(root, 'toApply');
      fixture.detectChanges();
      const dialog = root.querySelector('app-correction-dialog')!;
      expect(dialog.textContent).toContain('correção');
      expect(moveJob).not.toHaveBeenCalled();

      (dialog.querySelector('button[type=button]') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(root.querySelector('app-correction-dialog')).toBeNull();
      expect(moveJob).not.toHaveBeenCalled();
    });

    it('sends the Correction once confirmed', async () => {
      const { fixture, root, moveJob } = await renderOwner();

      chooseStatus(root, 'toApply');
      fixture.detectChanges();
      root.querySelector('app-correction-dialog form')!.dispatchEvent(new Event('submit'));

      expect(moveJob).toHaveBeenCalledWith('1', 'toApply', undefined);
    });

    it('records a follow-up from the drawer and the card stops being late', async () => {
      const recordFollowUp = vi.fn(async () => ({
        lastFollowUpAt: new Date().toISOString(),
        followUpDueAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      }));
      const { fixture, root } = await renderOwner(aJob({ stage: 'interview', followUpDue: true }), {
        recordFollowUp,
      });
      expect(root.querySelector('app-job-card .days.warn')).not.toBeNull();

      const button = [...root.querySelectorAll('app-job-drawer button')].find((b) =>
        b.textContent!.includes('Fiz follow-up'),
      ) as HTMLButtonElement;
      button.click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(recordFollowUp).toHaveBeenCalledWith('1');
      expect(root.querySelector('app-job-card .days.warn')).toBeNull();
      expect(root.querySelector('app-job-drawer')!.textContent).toContain('Último follow-up');
    });

    it('offers a follow-up only in Applied and Interview', async () => {
      const { root } = await renderOwner(aJob({ stage: 'offer' }));

      expect(root.querySelector('app-job-drawer')!.textContent).not.toContain('Fiz follow-up');
    });

    it('moves forward without asking', async () => {
      const { root, moveJob } = await renderOwner();

      chooseStatus(root, 'interview');

      expect(moveJob).toHaveBeenCalledWith('1', 'interview', undefined);
    });

    it('reopens a discarded card in its earlier Status, and refuses other targets', async () => {
      const { fixture, root, moveJob } = await renderOwner(
        aJob({ stage: 'discarded', discardReason: 'noResponse' }),
      );
      expect(root.querySelector('app-job-card')!.getAttribute('draggable')).toBe('false');

      chooseStatus(root, 'new');
      expect(moveJob).not.toHaveBeenCalled();

      (root.querySelector('button.reopen') as HTMLButtonElement).click();
      await fixture.whenStable();

      expect(moveJob).toHaveBeenCalledWith('1', 'interview', undefined);
      const card = TestBed.inject(FunnelStore).jobs()[0];
      expect(card.stage).toBe('interview');
      expect(card.discardReason).toBeUndefined();
    });
  });

  it('shows new Opportunities as they arrive: highlighted in New, counted, and announced', async () => {
    const live = fakeLive();
    let jobs = [aJob({ id: 'old', company: 'Old Co' })];
    TestBed.configureTestingModule({
      imports: [Kanban],
      providers: [
        provideRouter([]),
        { provide: FUNNEL_API, useValue: fakeFunnelApi([], { getJobs: async () => jobs }) },
        { provide: FUNNEL_LIVE, useValue: live.live },
      ],
    });
    const store = TestBed.inject(FunnelStore);
    store.liveWaits = { batchMs: 0, highlightMs: 1_000 };
    await store.load();
    const fixture = TestBed.createComponent(Kanban);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    jobs = [aJob({ id: 'a', company: 'New Co' }), aJob({ id: 'b' }), ...jobs];
    live.created('a');
    live.created('b');
    await new Promise((resolve) => setTimeout(resolve, 10));
    fixture.detectChanges();
    await fixture.whenStable();

    const newColumn = root.querySelector('section[aria-label="Nova"]')!;
    expect(newColumn.querySelector('h3 .n')!.textContent).toBe('3');
    expect(root.querySelectorAll('article.fresh').length).toBe(2);
    expect(root.querySelector('article.fresh .fresh-tag')!.textContent).toContain('nova');
    expect(root.querySelector('.toast')!.textContent).toContain('2 vagas novas chegaram');
  });
});
