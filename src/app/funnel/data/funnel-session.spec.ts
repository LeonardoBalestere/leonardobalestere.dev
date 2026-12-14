import { FunnelSession } from './funnel-session';

describe('FunnelSession sign-out', () => {
  beforeEach(() =>
    sessionStorage.setItem(
      'funnel.accessToken',
      JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }),
    ),
  );
  afterEach(() => sessionStorage.clear());

  function sessionWith(auth: FunnelSession['auth']): FunnelSession {
    const session = new FunnelSession();
    Object.defineProperty(session, 'auth', { value: auth });
    return session;
  }

  it("also ends the Hosted UI session through the pool's sign-out URL", () => {
    const session = sessionWith({
      kind: 'cognito',
      hostedUi: 'https://auth.example.com',
      clientId: 'abc',
      redirectUri: 'https://site.example/funnel/signed-in',
      signOutUri: 'https://site.example/funnel',
    });

    const next = new URL(session.signOut()!);

    expect(session.signedIn).toBe(false);
    expect(next.origin + next.pathname).toBe('https://auth.example.com/logout');
    expect(next.searchParams.get('client_id')).toBe('abc');
    expect(next.searchParams.get('logout_uri')).toBe('https://site.example/funnel');
  });

  it('only clears the token without a sign-out URL', () => {
    const session = sessionWith({ kind: 'development' });

    expect(session.signOut()).toBeNull();
    expect(session.signedIn).toBe(false);
  });
});
