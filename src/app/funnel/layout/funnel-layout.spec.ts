import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FunnelLayout } from './funnel-layout';
import { PageLocation } from '../data/page-location';

describe('FunnelLayout', () => {
  const assign = vi.fn();

  beforeEach(() => {
    assign.mockReset();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [FunnelLayout],
      providers: [provideRouter([]), { provide: PageLocation, useValue: { assign } }],
    });
  });

  afterEach(() => sessionStorage.clear());

  function render(): HTMLElement {
    const fixture = TestBed.createComponent(FunnelLayout);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const actions = (root: HTMLElement) =>
    [...root.querySelectorAll('.actions .btn')].map((el) => el.textContent!.trim());

  it('offers Sign in to a visitor', () => {
    expect(actions(render())).toEqual(['Entrar']);
  });

  it('offers Sign out to the signed-in owner and reloads into the demo', () => {
    sessionStorage.setItem(
      'funnel.accessToken',
      JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }),
    );
    const root = render();
    expect(actions(root)).toEqual(['Sair']);

    (root.querySelector('.actions button.btn') as HTMLButtonElement).click();

    expect(sessionStorage.getItem('funnel.accessToken')).toBeNull();
    expect(assign).toHaveBeenCalledWith('/funnel/dashboard');
  });
});
