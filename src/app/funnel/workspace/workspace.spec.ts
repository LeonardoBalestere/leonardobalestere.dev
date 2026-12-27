import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Workspace } from './workspace';
import { FUNNEL_API, FunnelApiError } from '../data/funnel-api';
import { fakeFunnelApi } from '../data/funnel-testing';

describe('Workspace', () => {
  afterEach(() => sessionStorage.clear());

  function newJobButton(): HTMLButtonElement | undefined {
    TestBed.configureTestingModule({
      imports: [Workspace],
      providers: [provideRouter([]), { provide: FUNNEL_API, useValue: fakeFunnelApi() }],
    });
    const fixture = TestBed.createComponent(Workspace);
    fixture.detectChanges();
    return [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find((b) =>
      b.textContent!.includes('Nova vaga'),
    );
  }

  it("doesn't offer a visitor the new job form", () => {
    expect(newJobButton()).toBeUndefined();
  });

  it('offers the signed-in owner the new job form', () => {
    sessionStorage.setItem(
      'funnel.accessToken',
      JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }),
    );
    expect(newJobButton()?.disabled).toBe(false);
  });

  it('asks the visitor to wait a minute on a 429, instead of an empty board', async () => {
    TestBed.configureTestingModule({
      imports: [Workspace],
      providers: [
        provideRouter([]),
        {
          provide: FUNNEL_API,
          useValue: fakeFunnelApi([], {
            getJobs: () => Promise.reject(new FunnelApiError(429, null, '429')),
          }),
        },
      ],
    });
    const fixture = TestBed.createComponent(Workspace);
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    expect(root.querySelector('[role=alert]')!.textContent).toContain('Espere um minuto');
    expect(root.querySelector('router-outlet')).toBeNull();
  });

  it('tells the owner the session ended and offers to sign in again', async () => {
    sessionStorage.setItem(
      'funnel.accessToken',
      JSON.stringify({ token: 'tok', expiresAt: Date.now() - 1000 }),
    );
    TestBed.configureTestingModule({
      imports: [Workspace],
      providers: [provideRouter([]), { provide: FUNNEL_API, useValue: fakeFunnelApi() }],
    });
    const fixture = TestBed.createComponent(Workspace);
    await fixture.whenStable();
    fixture.detectChanges();
    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role=alert]')!;

    expect(alert.textContent).toContain('Sua sessão terminou');
    expect(alert.querySelector('a')!.getAttribute('href')).toBe('/funnel/login');
  });

  it("links Curation and counts Catalog's pending suggestions", async () => {
    TestBed.configureTestingModule({
      imports: [Workspace],
      providers: [
        provideRouter([]),
        {
          provide: FUNNEL_API,
          useValue: fakeFunnelApi([], {
            getSuggestions: async () => [
              { kind: 'term', rawValue: 'Dot Net', occurrences: 3 },
              { kind: 'channel', rawValue: 'remotar', occurrences: 1 },
            ],
          }),
        },
      ],
    });
    const fixture = TestBed.createComponent(Workspace);
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    await fixture.whenStable();
    const link = (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>(
      'a.curation',
    )!;

    expect(link.getAttribute('href')).toBe('/curation');
    expect(link.querySelector('.badge')!.textContent!.trim()).toBe('2');
  });
});
