import { InjectionToken, inject } from '@angular/core';
import { FunnelSession } from './funnel-session';

/** O que o hub do Funnel diz quando uma vaga entra no funil (job-funnel src/funnel/docs/live-boards.md). */
export interface OpportunityCreated {
  opportunityId: string;
  postingId: string;
}

export interface LiveHandlers {
  /** Uma Opportunity nova no Tenant deste quadro. */
  created(message: OpportunityCreated): void;
  /** A conexão voltou: o que chegou enquanto caiu não é repetido, então a lista é relida. */
  reconnected(): void;
}

/** O quadro ao vivo: conecta, avisa e, ao fechar, para de tentar. */
export interface FunnelLive {
  connect(handlers: LiveHandlers): () => void;
}

/** A parte da HubConnection do SignalR que o quadro usa; os testes passam uma falsa. */
export interface HubLike {
  on(method: 'OpportunityCreated', handler: (message: OpportunityCreated) => void): void;
  onreconnected(handler: () => void): void;
  start(): Promise<void>;
  stop(): Promise<void>;
}

export type HubFactory = (url: string, token: () => string | null) => Promise<HubLike>;

/** Espera entre tentativas: 1 s, 2 s, 4 s… até 30 s, sem desistir. */
export function retryDelay(attempt: number): number {
  return Math.min(30_000, 1_000 * 2 ** attempt);
}

/** Nada ao vivo: ambiente sem API. */
export const NO_LIVE: FunnelLive = { connect: () => () => undefined };

/**
 * O hub `/v1/live` do Funnel, só por WebSocket e sem negociação (a negociação é um POST, que a
 * demonstração recusa). Sem token, o quadro ouve o Tenant de demonstração. Uma falha nunca chega
 * ao quadro: a conexão tenta de novo com espera crescente, e o quadro funciona sem ela.
 */
export class SignalRFunnelLive implements FunnelLive {
  constructor(
    private readonly url: string,
    private readonly token: () => string | null,
    private readonly hub: HubFactory = signalRHub,
  ) {}

  connect(handlers: LiveHandlers): () => void {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let connection: HubLike | undefined;

    const start = async (attempt: number): Promise<void> => {
      try {
        if (!connection) {
          connection = await this.hub(`${this.url}/v1/live`, this.token);
          connection.on('OpportunityCreated', (message) => handlers.created(message));
          connection.onreconnected(() => handlers.reconnected());
        }
        if (stopped) return;
        await connection.start();
        if (stopped) void connection.stop();
        // Se a primeira tentativa falhou, algo pode ter chegado nesse meio-tempo.
        else if (attempt > 0) handlers.reconnected();
      } catch {
        if (!stopped) timer = setTimeout(() => void start(attempt + 1), retryDelay(attempt));
      }
    };
    void start(0);

    return () => {
      stopped = true;
      clearTimeout(timer);
      void connection?.stop().catch(() => undefined);
    };
  }
}

/** O cliente do SignalR é carregado só quando o quadro abre. */
async function signalRHub(url: string, token: () => string | null): Promise<HubLike> {
  const signalR = await import('@microsoft/signalr');
  const connection = new signalR.HubConnectionBuilder()
    .withUrl(url, {
      skipNegotiation: true,
      transport: signalR.HttpTransportType.WebSockets,
      accessTokenFactory: () => token() ?? '',
    })
    .withAutomaticReconnect({
      nextRetryDelayInMilliseconds: (context) => retryDelay(context.previousRetryCount),
    })
    .configureLogging(signalR.LogLevel.None)
    .build();
  return {
    on: (method, handler) => connection.on(method, handler),
    onreconnected: (handler) => connection.onreconnected(handler),
    start: () => connection.start(),
    stop: () => connection.stop(),
  };
}

export const FUNNEL_LIVE = new InjectionToken<FunnelLive>('FunnelLive', {
  providedIn: 'root',
  factory: () => {
    const session = inject(FunnelSession);
    return session.apiUrl ? new SignalRFunnelLive(session.apiUrl, () => session.token) : NO_LIVE;
  },
});
