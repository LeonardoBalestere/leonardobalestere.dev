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
});
