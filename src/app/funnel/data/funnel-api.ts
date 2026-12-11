import { InjectionToken, inject } from '@angular/core';
import { DashboardSummary, DiscardReason, Job, Origin, Stage } from '../funnel.models';
import { createSampleJobs, createSampleSummary } from './sample-data';
import { FunnelSession } from './funnel-session';

/** Contrato com o backend do funil. A tela é a mesma para o dono e para a demonstração. */
export interface FunnelApi {
  getJobs(): Promise<Job[]>;
  getSummary(): Promise<DashboardSummary>;
  moveJob(id: string, stage: Stage, reason?: DiscardReason): Promise<void>;
  saveNotes(id: string, notes: string): Promise<void>;
}

/**
 * Modo demonstração: serve o conjunto de exemplo e aceita as alterações só na
 * memória da página. Recarregar volta ao estado inicial.
 */
export class DemoFunnelApi implements FunnelApi {
  getJobs(): Promise<Job[]> {
    return Promise.resolve(createSampleJobs());
  }

  getSummary(): Promise<DashboardSummary> {
    return Promise.resolve(createSampleSummary());
  }

  moveJob(): Promise<void> {
    return Promise.resolve();
  }

  saveNotes(): Promise<void> {
    return Promise.resolve();
  }
}

// Os enums da API (/v1) chegam como os nomes do C#, em PascalCase.
type ApiStatus = 'New' | 'ToApply' | 'Applied' | 'Interview' | 'Offer' | 'Accepted' | 'Discarded';
type ApiDiscardReason =
  | 'NotInterested'
  | 'RejectedByCompany'
  | 'NoResponse'
  | 'PostingClosed'
  | 'OfferDeclined'
  | 'Duplicate';

interface ApiOpportunity {
  id: string;
  status: ApiStatus;
  discardReason?: ApiDiscardReason | null;
  title: string;
  company: string;
  url: string;
  location: string;
  channel: string;
  origin: 'AutomatedSearch' | 'EmailAlert' | 'Manual';
  fitScore?: number | null;
  fitReason?: string | null;
  terms: string[];
  appliedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

const STATUS_TO_STAGE: Record<ApiStatus, Stage> = {
  New: 'new',
  ToApply: 'toApply',
  Applied: 'applied',
  Interview: 'interview',
  Offer: 'offer',
  // O kanban ainda não tem a coluna de aceita; a oferta é a etapa mais próxima.
  Accepted: 'offer',
  Discarded: 'discarded',
};

const STAGE_TO_STATUS: Record<Stage, ApiStatus> = {
  new: 'New',
  toApply: 'ToApply',
  applied: 'Applied',
  interview: 'Interview',
  offer: 'Offer',
  discarded: 'Discarded',
};

const REASON_FROM_API: Record<ApiDiscardReason, DiscardReason> = {
  NotInterested: 'notInterested',
  RejectedByCompany: 'companyRejected',
  NoResponse: 'noResponse',
  PostingClosed: 'positionClosed',
  OfferDeclined: 'declinedOffer',
  // Sem equivalente na tela; quem descarta por duplicidade não tem interesse nela.
  Duplicate: 'notInterested',
};

const REASON_TO_API: Record<DiscardReason, ApiDiscardReason> = {
  notInterested: 'NotInterested',
  companyRejected: 'RejectedByCompany',
  noResponse: 'NoResponse',
  positionClosed: 'PostingClosed',
  declinedOffer: 'OfferDeclined',
};

const ORIGIN_FROM_API: Record<ApiOpportunity['origin'], Origin> = {
  AutomatedSearch: 'automatedSearch',
  EmailAlert: 'emailAlert',
  Manual: 'manual',
};

/** O dono, contra a API do job-funnel, com o access token da sessão. */
export class HttpFunnelApi implements FunnelApi {
  /** A versão que a lista mostrou, que a transição precisa citar (409 se mudou no meio). */
  private readonly versions = new Map<string, number>();

  constructor(
    private readonly baseUrl: string,
    private readonly token: () => string | null,
  ) {}

  async getJobs(): Promise<Job[]> {
    const list = await this.request<{ items: ApiOpportunity[] }>('GET', '/v1/opportunities');
    const notes = await Promise.all(
      list.items.map((item) =>
        this.request<{ notes: string }>('GET', `/v1/opportunities/${item.id}/notes`).then(
          (body) => body.notes,
          () => '',
        ),
      ),
    );
    return list.items.map((item, index) => {
      this.versions.set(item.id, item.version);
      return toJob(item, notes[index]);
    });
  }

  /** O serviço Painel ainda não existe; até lá o painel mostra os números de exemplo. */
  getSummary(): Promise<DashboardSummary> {
    return Promise.resolve(createSampleSummary());
  }

  async moveJob(id: string, stage: Stage, reason?: DiscardReason): Promise<void> {
    const changed = await this.request<{ version: number }>(
      'POST',
      `/v1/opportunities/${id}/transitions`,
      {
        status: STAGE_TO_STATUS[stage],
        discardReason: reason ? REASON_TO_API[reason] : null,
        version: this.versions.get(id),
      },
    );
    this.versions.set(id, changed.version);
  }

  async saveNotes(id: string, notes: string): Promise<void> {
    await this.request('PUT', `/v1/opportunities/${id}/notes`, { notes });
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    const token = this.token();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${method} ${path} respondeu ${response.status}.`);
    return (response.status === 204 ? undefined : await response.json()) as T;
  }
}

function toJob(item: ApiOpportunity, notes: string): Job {
  const stage = STATUS_TO_STAGE[item.status];
  // A lista não traz o histórico; basta a última mudança para os dias na etapa.
  const history = [{ stage: 'new' as Stage, at: item.createdAt }];
  if (item.appliedAt && stage !== 'applied') history.push({ stage: 'applied', at: item.appliedAt });
  if (stage !== 'new') history.push({ stage, at: item.updatedAt });
  return {
    id: item.id,
    title: item.title,
    company: item.company,
    location: item.location,
    url: item.url,
    fit: item.fitScore ?? 0,
    fitReason: item.fitReason ?? '',
    channel: item.channel,
    origin: ORIGIN_FROM_API[item.origin],
    requiredTerms: item.terms,
    niceToHaveTerms: [],
    stage,
    history,
    discardReason: item.discardReason ? REASON_FROM_API[item.discardReason] : undefined,
    notes,
  };
}

export const FUNNEL_API = new InjectionToken<FunnelApi>('FunnelApi', {
  providedIn: 'root',
  factory: () => {
    const session = inject(FunnelSession);
    // Sem API configurada ou sem login, a tela é a demonstração.
    return session.apiUrl && session.signedIn
      ? new HttpFunnelApi(session.apiUrl, () => session.token)
      : new DemoFunnelApi();
  },
});
