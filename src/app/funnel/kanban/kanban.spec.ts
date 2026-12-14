import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Kanban } from './kanban';
import { FUNNEL_API, FunnelApi } from '../data/funnel-api';
import { FunnelStore } from '../data/funnel-store';
import { aJob, fakeFunnelApi } from '../data/funnel-testing';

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
});
