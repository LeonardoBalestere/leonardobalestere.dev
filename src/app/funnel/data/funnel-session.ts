import { Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';

const TOKEN_KEY = 'funnel.accessToken';
const VERIFIER_KEY = 'funnel.pkceVerifier';

interface TokenResponse {
  access_token: string;
  expires_in: number;
}

interface StoredToken {
  token: string;
  /** epoch ms */
  expiresAt: number;
}

/**
 * Sessão do dono: guarda o access token na aba (sessionStorage) e sabe obtê-lo conforme o
 * ambiente: do emissor local da API em Development ou do Cognito com código de autorização e PKCE.
 */
@Injectable({ providedIn: 'root' })
export class FunnelSession {
  readonly auth = environment.auth;
  readonly apiUrl = environment.apiUrl;

  /** Há como entrar neste ambiente. */
  get canSignIn(): boolean {
    return this.apiUrl !== null && this.auth.kind !== 'none';
  }

  /** O token, enquanto vale; um token vencido fica guardado só para dizer que a sessão terminou. */
  get token(): string | null {
    const stored = this.stored();
    return stored && stored.expiresAt > Date.now() ? stored.token : null;
  }

  get signedIn(): boolean {
    return this.token !== null;
  }

  /** O dono entrou nesta aba e a sessão terminou (venceu ou a API respondeu 401), sem sair. */
  get ended(): boolean {
    const stored = this.stored();
    return stored !== null && stored.expiresAt <= Date.now();
  }

  /** A API recusou o token (401): a sessão termina como se tivesse vencido. */
  end(): void {
    const stored = this.stored();
    if (stored) sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ ...stored, expiresAt: 0 }));
  }

  /**
   * Apaga o token da aba e responde para onde ir: o logout do Hosted UI, que encerra a sessão do
   * Cognito e volta ao signOutUri, ou nulo quando basta recarregar o funil.
   */
  signOut(): string | null {
    sessionStorage.removeItem(TOKEN_KEY);
    if (this.auth.kind !== 'cognito' || !this.auth.signOutUri) return null;
    const params = new URLSearchParams({
      client_id: this.auth.clientId,
      logout_uri: this.auth.signOutUri,
    });
    return `${this.auth.hostedUi}/logout?${params}`;
  }

  private stored(): StoredToken | null {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as StoredToken) : null;
  }

  /** Development: pede o token à API. Cognito: redireciona ao Hosted UI e volta em /funnel/signed-in. */
  async signIn(): Promise<'signed-in' | 'redirected'> {
    if (!this.canSignIn) throw new Error('Este ambiente não tem login.');
    if (this.auth.kind === 'development') {
      const response = await fetch(`${this.apiUrl}/dev/token`, { method: 'POST' });
      if (!response.ok)
        throw new Error(`A API recusou o token de desenvolvimento (${response.status}).`);
      this.store((await response.json()) as TokenResponse);
      return 'signed-in';
    }
    if (this.auth.kind === 'cognito') {
      const verifier = randomUrlSafe(48);
      sessionStorage.setItem(VERIFIER_KEY, verifier);
      const params = new URLSearchParams({
        response_type: 'code',
        client_id: this.auth.clientId,
        redirect_uri: this.auth.redirectUri,
        scope: 'openid email',
        code_challenge_method: 'S256',
        code_challenge: await challengeFor(verifier),
      });
      window.location.assign(`${this.auth.hostedUi}/oauth2/authorize?${params}`);
      return 'redirected';
    }
    throw new Error('Este ambiente não tem login.');
  }

  /** Troca o código que o Cognito devolveu pelo token, com o verifier guardado antes do redirect. */
  async completeCognitoSignIn(code: string): Promise<void> {
    if (this.auth.kind !== 'cognito') throw new Error('O login deste ambiente não é o Cognito.');
    const verifier = sessionStorage.getItem(VERIFIER_KEY);
    if (!verifier) throw new Error('O login não começou nesta aba; entre de novo.');
    sessionStorage.removeItem(VERIFIER_KEY);
    const response = await fetch(`${this.auth.hostedUi}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: this.auth.clientId,
        redirect_uri: this.auth.redirectUri,
        code,
        code_verifier: verifier,
      }),
    });
    if (!response.ok) throw new Error(`O Cognito recusou o código (${response.status}).`);
    this.store((await response.json()) as TokenResponse);
  }

  private store(response: TokenResponse): void {
    const stored: StoredToken = {
      token: response.access_token,
      expiresAt: Date.now() + response.expires_in * 1000,
    };
    sessionStorage.setItem(TOKEN_KEY, JSON.stringify(stored));
  }
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomUrlSafe(length: number): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(length)));
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}
