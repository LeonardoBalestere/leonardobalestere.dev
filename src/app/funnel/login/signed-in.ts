import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { injectFunnelText } from '../funnel.i18n';
import { FunnelSession } from '../data/funnel-session';

/**
 * Rota para onde o user pool do Cognito devolve o navegador com o código de autorização.
 * Com o Cognito configurado no ambiente, troca o código pelo token (PKCE) e entra no funil;
 * sem ele, só mostra o código, para validar o login com o roteiro do infra/README.md §5.
 */
@Component({
  selector: 'app-signed-in',
  imports: [RouterLink],
  template: `
    <main class="wrap">
      <section class="card box">
        <span class="mono-kicker">{{ t().signedIn.kicker }}</span>
        @if (exchangeError()) {
          <h1>{{ t().signedIn.error }}</h1>
          <p class="mono">{{ exchangeError() }}</p>
        } @else if (code && exchanging) {
          <h1>{{ t().signedIn.title }}</h1>
        } @else if (code) {
          <h1>{{ t().signedIn.title }}</h1>
          <p>{{ t().signedIn.text }}</p>
          <label class="field">
            <span>{{ t().signedIn.code }}</span>
            <input type="text" readonly [value]="code" (focus)="select($event)" />
          </label>
          <button type="button" class="btn btn-primary" (click)="copy()">
            {{ copied() ? t().signedIn.copied : t().signedIn.copy }}
          </button>
        } @else if (error) {
          <h1>{{ t().signedIn.error }}</h1>
          <p class="mono">{{ error }}{{ errorDescription ? ': ' + errorDescription : '' }}</p>
        } @else {
          <h1>{{ t().signedIn.missing }}</h1>
        }
        <a class="btn btn-ghost" routerLink="/funnel/login">{{ t().signedIn.back }}</a>
      </section>
    </main>
  `,
  styles: `
    .wrap {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: calc(100dvh - 70px);
      padding: 40px 18px;
    }
    .box {
      display: flex;
      flex-direction: column;
      gap: 16px;
      width: min(520px, 100%);
      padding: 36px;
    }
    h1 {
      margin: 0;
      font-family: var(--font-heading);
      font-size: 28px;
      letter-spacing: -0.8px;
    }
    p {
      margin: 0;
      font-size: 14px;
      line-height: 1.6;
      color: var(--text-muted);
    }
    .mono {
      font-family: var(--font-mono);
      word-break: break-word;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--text-faint);
    }
    input {
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: transparent;
      color: var(--text);
      font-family: var(--font-mono);
      font-size: 13px;
    }
    .btn {
      padding: 14px;
    }
  `,
})
export class SignedIn implements OnInit {
  protected readonly t = injectFunnelText();
  private readonly session = inject(FunnelSession);
  private readonly params = inject(ActivatedRoute).snapshot.queryParamMap;

  protected readonly code = this.params.get('code');
  protected readonly error = this.params.get('error');
  protected readonly errorDescription = this.params.get('error_description');
  protected readonly copied = signal(false);
  protected readonly exchanging = this.session.auth.kind === 'cognito' && this.session.canSignIn;
  protected readonly exchangeError = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    if (!this.code || !this.exchanging) return;
    try {
      await this.session.completeCognitoSignIn(this.code);
      window.location.assign('/funnel/dashboard');
    } catch (error) {
      this.exchangeError.set(error instanceof Error ? error.message : String(error));
    }
  }

  protected select(event: FocusEvent): void {
    (event.target as HTMLInputElement).select();
  }

  protected async copy(): Promise<void> {
    if (!this.code) return;
    await navigator.clipboard.writeText(this.code);
    this.copied.set(true);
  }
}
