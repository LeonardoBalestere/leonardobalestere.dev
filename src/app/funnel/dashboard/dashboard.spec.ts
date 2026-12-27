import { TestBed } from '@angular/core/testing';
import { Dashboard } from './dashboard';
import { FUNNEL_API, FunnelApi, FunnelApiError } from '../data/funnel-api';
import { FunnelStore } from '../data/funnel-store';
import { fakeFunnelApi, someMetrics } from '../data/funnel-testing';

describe('Dashboard', () => {
  afterEach(() => sessionStorage.clear());

  async function render(api: FunnelApi) {
    TestBed.configureTestingModule({
      imports: [Dashboard],
      providers: [{ provide: FUNNEL_API, useValue: api }],
    });
    const store = TestBed.inject(FunnelStore);
    await store.load();
    const fixture = TestBed.createComponent(Dashboard);
    await settle(fixture);
    return { fixture, root: fixture.nativeElement as HTMLElement, store };
  }

  /** Deixa as leituras pendentes responderem e redesenha. */
  async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  const text = (root: HTMLElement) => root.textContent!.replace(/\s+/g, ' ');

  it('shows the six metrics the Dashboard service answers, without the sample marking', async () => {
    const { root } = await render(fakeFunnelApi());

    expect(text(root)).toContain('12');
    expect(text(root)).toContain('+3');
    expect(text(root)).toContain('25%');
    expect(root.querySelector('app-stage-conversion-chart')).not.toBeNull();
    expect(root.querySelector('app-channel-response-chart')).not.toBeNull();
    expect(root.querySelector('app-fit-comparison')).not.toBeNull();
    expect(root.querySelector('app-daily-new-chart')).not.toBeNull();
    expect(root.querySelector('app-cv-coverage')!.textContent).toContain('.NET');
    expect(text(root)).not.toMatch(/sample|exemplo/i);
  });

  it('reads the demonstration anonymously, as anyone who has not signed in', async () => {
    let read = 0;
    const { root } = await render(
      fakeFunnelApi([], {
        getDashboard: async () => {
          read++;
          return someMetrics({ applications: 7 });
        },
      }),
    );

    expect(read).toBe(1);
    expect(root.querySelector('.kpis')!.textContent).toContain('7');
  });

  it('says the numbers are loading until they arrive', async () => {
    let answer!: (metrics: ReturnType<typeof someMetrics>) => void;
    const { root, fixture } = await render(
      fakeFunnelApi([], { getDashboard: () => new Promise((resolve) => (answer = resolve)) }),
    );

    expect(root.querySelector('.loading[role="status"]')).not.toBeNull();
    expect(root.querySelector('app-cv-coverage')).toBeNull();

    answer(someMetrics());
    await settle(fixture);
    expect(root.querySelector('.loading')).toBeNull();
    expect(root.querySelector('app-cv-coverage')).not.toBeNull();
  });

  it('says when the numbers could not be read and reads them again on retry', async () => {
    let fail = true;
    const { root, fixture } = await render(
      fakeFunnelApi([], {
        getDashboard: async () => {
          if (fail) throw new FunnelApiError(503, null, 'down');
          return someMetrics();
        },
      }),
    );

    expect(root.querySelector('[role="alert"]')!.textContent).toMatch(/painel|dashboard/i);

    fail = false;
    root.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    await settle(fixture);
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(root.querySelector('app-stage-conversion-chart')).not.toBeNull();
  });

  it('shows a dash where there is no response rate or fit yet, and says a panel has no data', async () => {
    const { root } = await render(
      fakeFunnelApi([], {
        getDashboard: async () =>
          someMetrics({
            responseRate: null,
            fit: { advanced: null, discarded: null },
            responseByChannel: [],
            coverage: [],
          }),
      }),
    );

    expect(root.querySelectorAll('.kpi .value')[2].textContent!.trim()).toBe('–');
    expect(root.querySelectorAll('app-fit-comparison .big')[0].textContent!.trim()).toBe('–');
    expect(root.querySelectorAll('app-fit-comparison .scale b').length).toBe(0);
    expect(root.querySelectorAll('.empty').length).toBe(2);
  });
});
