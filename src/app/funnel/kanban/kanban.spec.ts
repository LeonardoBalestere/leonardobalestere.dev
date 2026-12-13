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
});
