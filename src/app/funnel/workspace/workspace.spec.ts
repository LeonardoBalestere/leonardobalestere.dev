import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Workspace } from './workspace';
import { DemoFunnelApi, FUNNEL_API } from '../data/funnel-api';

describe('Workspace', () => {
  afterEach(() => sessionStorage.clear());

  function newJobButton(): HTMLButtonElement | undefined {
    TestBed.configureTestingModule({
      imports: [Workspace],
      providers: [provideRouter([]), { provide: FUNNEL_API, useValue: new DemoFunnelApi() }],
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
});
