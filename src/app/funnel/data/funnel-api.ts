import { InjectionToken, inject } from '@angular/core';
import {
  CoverageLevel,
  CuratedChannel,
  CuratedTerm,
  CurationOutcome,
  DashboardMetrics,
  MappingSuggestion,
  SuggestionDecision,
  SuggestionKind,
  DashboardSummary,
  DiscardReason,
  Job,
  ListQuery,
  NewPosting,
  Origin,
  CatalogRegistration,
  DuplicateCandidate,
  DuplicateDecision,
  DuplicatePosting,
  ReminderSettings,
  ReminderSettingsSave,
  Stage,
  Transition,
  WorkMode,
} from '../funnel.models';
import { createSampleSummary } from './sample-data';
import { FunnelSession } from './funnel-session';
import { components, operations } from './funnel-api.contract';
import { components as CatalogComponents } from './catalog-api.contract';
import { components as DashboardComponents } from './dashboard-api.contract';

/** Onde uma Opportunity ficou depois de mudar de Status, como a API respondeu. */
export interface MovedJob {
  stage: Stage;
  discardReason?: DiscardReason;
  appliedAt?: string;
  /** ISO 8601; quando entrou no Status (uma Correction mantém a primeira entrada). */
  statusEnteredAt?: string;
  /** Pede Follow-up agora, pela regra do Funnel; ausente é não. */
  followUpDue?: boolean;
  /** ISO 8601; quando pede (ou passa a pedir) Follow-up; ausente fora de Applied e Interview. */
  followUpDueAt?: string;
}

/** Como ficou uma Opportunity depois de um Follow-up, como a API respondeu. */
export interface FollowedUpJob {
  lastFollowUpAt: string;
  followUpDueAt: string;
}

/** Uma recusa da API (status HTTP e problem details) ou, com status 0, uma falha de rede. */
export class FunnelApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: Schemas['HttpValidationProblemDetails'] | null,
    message: string,
  ) {
    super(message);
  }
}

/** Contrato com o backend do funil. A tela é a mesma para o dono e para a demonstração. */
export interface FunnelApi {
  /** A lista, filtrada, buscada e ordenada pela API. */
  getJobs(query?: ListQuery): Promise<Job[]>;
  getNotes(id: string): Promise<string>;
  /** As Transitions da Opportunity, da mais antiga à mais nova. */
  getTransitions(id: string): Promise<Transition[]>;
  /** O cabeçalho da área de trabalho, ainda de exemplo. */
  getSummary(): Promise<DashboardSummary>;
  /** Os seis números do painel, do serviço Dashboard, dos últimos 30 dias. */
  getDashboard(): Promise<DashboardMetrics>;
  /** Responde onde a Opportunity ficou; recusas chegam como FunnelApiError. */
  moveJob(id: string, stage: Stage, reason?: DiscardReason): Promise<MovedJob>;
  saveNotes(id: string, notes: string): Promise<void>;
  /** Registra que o dono cobrou a empresa; 422 fora de Applied e Interview. */
  recordFollowUp(id: string): Promise<FollowedUpJob>;
  /** Os prazos do Tenant; a demonstração tem os seus, só leitura. */
  getReminderSettings(): Promise<ReminderSettings>;
  /** Troca os dois prazos de uma vez; valores fora do limite voltam como `invalid`. */
  saveReminderSettings(settings: ReminderSettings): Promise<ReminderSettingsSave>;
  /** Descarta por falta de resposta as vagas vencidas (regra 7); responde quais descartou. */
  processDeadlines(): Promise<string[]>;
  /** Só o dono adiciona uma vaga à mão, no Catálogo; a Opportunity chega depois. */
  registerPosting(posting: NewPosting): Promise<CatalogRegistration>;
  /** A Opportunity da vaga, se o funil já a tem; a lista inteira, sem filtro. */
  findByPosting(postingId: string): Promise<Job | null>;
  /** Os pares pendentes de possíveis duplicatas no Catálogo, do mais novo ao mais velho. */
  getDuplicates(): Promise<DuplicateCandidate[]>;
  /**
   * Decide um par no Catálogo. Junta mantendo a vaga que já existia e responde o id que virou
   * alias; `alreadyDecided` quando o par já tinha sido decidido (409).
   */
  decideDuplicate(
    id: string,
    decision: DuplicateDecision,
  ): Promise<{ kind: 'merged'; aliasPostingId: string } | { kind: 'distinct' | 'alreadyDecided' }>;
  /** As grafias e os canais pendentes no Catálogo, dos mais frequentes aos menos. */
  getSuggestions(): Promise<MappingSuggestion[]>;
  /** Decide uma sugestão; as vagas que a trazem são recatalogadas. */
  decideSuggestion(
    suggestion: Pick<MappingSuggestion, 'kind' | 'rawValue'>,
    decision: SuggestionDecision,
  ): Promise<CurationOutcome>;
  getTerms(): Promise<CuratedTerm[]>;
  getChannels(): Promise<CuratedChannel[]>;
  /** Troca a Coverage e a Evidence de um termo de uma vez. */
  setCoverage(termId: string, coverage: CoverageLevel, evidence: string): Promise<CurationOutcome>;
  /** Junta `termId` a `intoTermId`, que fica; as grafias de um passam ao outro. */
  mergeTerms(termId: string, intoTermId: string): Promise<CurationOutcome>;
}

// Os formatos da API (/v1) vêm do contrato copiado em contracts/ (`npm run funnel:contract`):
// uma mudança que quebre o contrato quebra o build, não o navegador.
type Schemas = components['schemas'];
type CatalogSchemas = CatalogComponents['schemas'];
type DashboardSchemas = DashboardComponents['schemas'];
type ApiOpportunity = Schemas['OpportunitySummary'];
type ApiStatus = Schemas['OpportunityStatus'];
type ApiDiscardReason = NonNullable<Schemas['DiscardReason']>;

const STATUS_TO_STAGE: Record<ApiStatus, Stage> = {
  New: 'new',
  ToApply: 'toApply',
  Applied: 'applied',
  Interview: 'interview',
  Offer: 'offer',
  Accepted: 'accepted',
  Discarded: 'discarded',
};

const STAGE_TO_STATUS: Record<Stage, ApiStatus> = {
  new: 'New',
  toApply: 'ToApply',
  applied: 'Applied',
  interview: 'Interview',
  offer: 'Offer',
  accepted: 'Accepted',
  discarded: 'Discarded',
};

const REASON_FROM_API: Record<ApiDiscardReason, DiscardReason> = {
  NotInterested: 'notInterested',
  RejectedByCompany: 'companyRejected',
  NoResponse: 'noResponse',
  PostingClosed: 'positionClosed',
  OfferDeclined: 'declinedOffer',
  Duplicate: 'duplicate',
};

const REASON_TO_API: Record<DiscardReason, ApiDiscardReason> = {
  notInterested: 'NotInterested',
  companyRejected: 'RejectedByCompany',
  noResponse: 'NoResponse',
  positionClosed: 'PostingClosed',
  declinedOffer: 'OfferDeclined',
  duplicate: 'Duplicate',
};

const WORK_MODE_TO_API: Record<WorkMode, Schemas['WorkMode']> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onSite: 'OnSite',
};

const WORK_MODE_FROM_API: Record<Schemas['WorkMode'], WorkMode> = {
  Remote: 'remote',
  Hybrid: 'hybrid',
  OnSite: 'onSite',
};

const COVERAGE_FROM_API: Record<CatalogSchemas['Coverage'], CoverageLevel> = {
  Have: 'has',
  Partial: 'partial',
  Unconfirmed: 'toConfirm',
  Gap: 'gap',
};

const COVERAGE_TO_API: Record<CoverageLevel, CatalogSchemas['Coverage']> = {
  has: 'Have',
  partial: 'Partial',
  toConfirm: 'Unconfirmed',
  gap: 'Gap',
};

const KIND_FROM_API: Record<CatalogSchemas['SuggestionKind'], SuggestionKind> = {
  Term: 'term',
  Channel: 'channel',
};

const KIND_TO_API: Record<SuggestionKind, CatalogSchemas['SuggestionKind']> = {
  term: 'Term',
  channel: 'Channel',
};

const ORIGIN_FROM_API: Record<Schemas['Origin'], Origin> = {
  AutomatedSearch: 'automatedSearch',
  EmailAlert: 'emailAlert',
  Manual: 'manual',
};

/**
 * A API do job-funnel: com o access token da sessão, o Tenant do dono; sem token, a requisição é
 * anônima e a API responde com o Tenant de demonstração, só leitura (403 em escrita, 60/min).
 */
export class HttpFunnelApi implements FunnelApi {
  /** A versão que a lista mostrou, que a transição precisa citar (409 se mudou no meio). */
  private readonly versions = new Map<string, number>();

  constructor(
    private readonly baseUrl: string,
    private readonly token: () => string | null,
    private readonly options = { configured: true },
  ) {}

  /** Só a lista: as notas de cada Opportunity são lidas quando o dono a abre. */
  async getJobs(query?: ListQuery): Promise<Job[]> {
    const list = await this.request<Schemas['OpportunityListResponse']>(
      'GET',
      '/v1/opportunities' + toSearchParams(query),
    );
    return list.items.map((item) => {
      this.versions.set(item.id, item.version);
      return toJob(item);
    });
  }

  async getNotes(id: string): Promise<string> {
    const body = await this.request<Schemas['OpportunityNotes']>(
      'GET',
      `/v1/opportunities/${id}/notes`,
    );
    return body.notes;
  }

  async getTransitions(id: string): Promise<Transition[]> {
    const list = await this.request<Schemas['TransitionListResponse']>(
      'GET',
      `/v1/opportunities/${id}/transitions`,
    );
    return list.items
      .map((item) => ({
        id: item.id,
        from: STATUS_TO_STAGE[item.fromStatus],
        to: STATUS_TO_STAGE[item.toStatus],
        at: item.occurredAt,
        actor: item.actor === 'Owner' ? ('owner' as const) : ('system' as const),
        discardReason: item.discardReason ? REASON_FROM_API[item.discardReason] : undefined,
        voided: item.voided,
      }))
      .sort((a, b) => a.at.localeCompare(b.at));
  }

  /** A rodada da busca e os e-mails ainda não têm API; até lá o cabeçalho é de exemplo. */
  getSummary(): Promise<DashboardSummary> {
    return Promise.resolve(createSampleSummary());
  }

  async getDashboard(): Promise<DashboardMetrics> {
    return toDashboardMetrics(
      await this.request<DashboardSchemas['DashboardSummary']>('GET', '/v1/dashboard/summary'),
    );
  }

  async moveJob(id: string, stage: Stage, reason?: DiscardReason): Promise<MovedJob> {
    const change: Schemas['ChangeStatusRequest'] = {
      status: STAGE_TO_STATUS[stage],
      discardReason: reason ? REASON_TO_API[reason] : null,
      version: this.versions.get(id) ?? null,
    };
    const changed = await this.request<Schemas['StatusChangedOpportunity']>(
      'POST',
      `/v1/opportunities/${id}/transitions`,
      change,
    );
    this.versions.set(id, changed.version);
    return {
      stage: STATUS_TO_STAGE[changed.status],
      discardReason: changed.discardReason ? REASON_FROM_API[changed.discardReason] : undefined,
      appliedAt: changed.appliedAt ?? undefined,
      statusEnteredAt: changed.statusEnteredAt,
      followUpDue: changed.followUpDue,
      followUpDueAt: changed.followUpDueAt ?? undefined,
    };
  }

  async saveNotes(id: string, notes: string): Promise<void> {
    const body: Schemas['ReplaceNotesRequest'] = { notes };
    await this.request('PUT', `/v1/opportunities/${id}/notes`, body);
  }

  async recordFollowUp(id: string): Promise<FollowedUpJob> {
    const followedUp = await this.request<Schemas['FollowedUpOpportunity']>(
      'POST',
      `/v1/opportunities/${id}/follow-ups`,
    );
    this.versions.set(id, followedUp.version);
    return {
      lastFollowUpAt: followedUp.lastFollowUpAt,
      followUpDueAt: followedUp.followUpDueAt,
    };
  }

  getReminderSettings(): Promise<ReminderSettings> {
    return this.request<Schemas['ReminderSettingsView']>('GET', '/v1/reminder-settings');
  }

  async saveReminderSettings(settings: ReminderSettings): Promise<ReminderSettingsSave> {
    const body: Schemas['ReplaceReminderSettingsRequest'] = settings;
    try {
      const saved = await this.request<Schemas['ReminderSettingsView']>(
        'PUT',
        '/v1/reminder-settings',
        body,
      );
      return { kind: 'saved', settings: saved };
    } catch (error) {
      if (error instanceof FunnelApiError && error.status === 400 && error.problem?.errors) {
        return { kind: 'invalid', errors: error.problem.errors };
      }
      throw error;
    }
  }

  async processDeadlines(): Promise<string[]> {
    const processed = await this.request<Schemas['ProcessedDeadlines']>('POST', '/v1/deadlines');
    return processed.discarded;
  }

  /**
   * O único lugar que registra uma vaga: `POST /v1/postings`, no Catálogo, a porta de entrada de
   * toda vaga (ADR 0002 do job-funnel). O Catálogo responde o id da vaga, derivado do link; a
   * Opportunity aparece no funil quando o Funnel consome o evento, cerca de um segundo depois
   * (ver FunnelStore.register). Um link que o Catálogo já tem responde 200 em vez de 201.
   */
  async registerPosting(posting: NewPosting): Promise<CatalogRegistration> {
    const body: CatalogSchemas['RegisterJobPostingRequest'] = {
      title: posting.title,
      company: posting.company,
      url: posting.url,
      workMode: WORK_MODE_TO_API[posting.workMode],
      origin: 'Manual',
      location: posting.location || null,
      level: posting.level || null,
      international: posting.international ?? false,
      salaryText: posting.salaryText || null,
      channel: posting.channel || null,
      publishedAt: posting.publishedAt || null,
      terms: posting.terms?.length ? posting.terms.map((spelling) => ({ spelling })) : null,
    };
    let status = 0;
    try {
      const registered = await this.request<CatalogSchemas['RegisteredJobPosting']>(
        'POST',
        '/v1/postings',
        body,
        (answered) => (status = answered),
      );
      return { kind: status === 201 ? 'created' : 'existing', postingId: registered.postingId };
    } catch (error) {
      if (error instanceof FunnelApiError && error.status === 400 && error.problem?.errors) {
        return { kind: 'invalid', errors: error.problem.errors };
      }
      throw error;
    }
  }

  async findByPosting(postingId: string): Promise<Job | null> {
    return (await this.getJobs()).find((job) => job.postingId === postingId) ?? null;
  }

  async getDuplicates(): Promise<DuplicateCandidate[]> {
    const list = await this.request<CatalogSchemas['DuplicateCandidateList']>(
      'GET',
      '/v1/duplicate-candidates',
    );
    return list.items.map((item) => ({
      id: item.id,
      detectedAt: item.detectedAt,
      existing: toDuplicatePosting(item.existing),
      new: toDuplicatePosting(item.new),
    }));
  }

  async decideDuplicate(
    id: string,
    decision: DuplicateDecision,
  ): Promise<{ kind: 'merged'; aliasPostingId: string } | { kind: 'distinct' | 'alreadyDecided' }> {
    const path = `/v1/duplicate-candidates/${encodeURIComponent(id)}/${decision}`;
    try {
      if (decision === 'distinct') {
        await this.request<void>('POST', path);
        return { kind: 'distinct' };
      }
      const merged = await this.request<CatalogSchemas['MergedDuplicate']>('POST', path);
      return { kind: 'merged', aliasPostingId: merged.aliasPostingId };
    } catch (error) {
      if (error instanceof FunnelApiError && error.status === 409)
        return { kind: 'alreadyDecided' };
      throw error;
    }
  }

  async getSuggestions(): Promise<MappingSuggestion[]> {
    const list = await this.request<CatalogSchemas['MappingSuggestionList']>(
      'GET',
      '/v1/taxonomy/suggestions',
    );
    return list.items.map((item) => ({
      kind: KIND_FROM_API[item.kind],
      rawValue: item.rawValue,
      occurrences: item.occurrences,
      suggestedTarget:
        item.suggestedTargetId && item.suggestedTargetName
          ? { id: item.suggestedTargetId, name: item.suggestedTargetName }
          : undefined,
      suggestedNewName: item.suggestedNewName ?? undefined,
    }));
  }

  decideSuggestion(
    suggestion: Pick<MappingSuggestion, 'kind' | 'rawValue'>,
    decision: SuggestionDecision,
  ): Promise<CurationOutcome> {
    const body: CatalogSchemas['SuggestionDecisionRequest'] = {
      kind: KIND_TO_API[suggestion.kind],
      rawValue: suggestion.rawValue,
      action:
        decision.action === 'approve' ? 'Approve' : decision.action === 'map' ? 'Map' : 'Ignore',
      targetId: decision.action === 'map' ? decision.targetId : null,
      name: decision.action === 'approve' ? decision.name : null,
    };
    return this.curate('/v1/taxonomy/suggestions/decision', 'POST', body);
  }

  async getTerms(): Promise<CuratedTerm[]> {
    const list = await this.request<CatalogSchemas['TermList']>('GET', '/v1/taxonomy/terms');
    return list.items.map((term) => ({
      id: term.id,
      name: term.name,
      category: term.category,
      spellings: term.spellings,
      coverage: COVERAGE_FROM_API[term.coverage],
      evidence: term.evidence,
      postings: term.postings,
    }));
  }

  async getChannels(): Promise<CuratedChannel[]> {
    const list = await this.request<CatalogSchemas['ChannelList']>('GET', '/v1/taxonomy/channels');
    return list.items.map((channel) => ({
      id: channel.id,
      name: channel.name,
      aliases: channel.aliases,
    }));
  }

  setCoverage(termId: string, coverage: CoverageLevel, evidence: string): Promise<CurationOutcome> {
    const body: CatalogSchemas['CoverageRequest'] = {
      coverage: COVERAGE_TO_API[coverage],
      evidence,
    };
    return this.curate(`/v1/taxonomy/terms/${encodeURIComponent(termId)}/coverage`, 'PUT', body);
  }

  mergeTerms(termId: string, intoTermId: string): Promise<CurationOutcome> {
    const body: CatalogSchemas['MergeTermsRequest'] = { intoTermId };
    return this.curate(`/v1/taxonomy/terms/${encodeURIComponent(termId)}/merge`, 'POST', body);
  }

  /** As recusas esperadas de uma curadoria voltam como resultado; as outras, como erro. */
  private async curate(path: string, method: string, body: unknown): Promise<CurationOutcome> {
    try {
      await this.request<CatalogSchemas['CurationDone']>(method, path, body);
      return 'done';
    } catch (error) {
      if (error instanceof FunnelApiError) {
        if (error.status === 409) return 'conflict';
        if (error.status === 404) return 'notFound';
        if (error.status === 400) return 'invalid';
      }
      throw error;
    }
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    onStatus?: (status: number) => void,
  ): Promise<T> {
    const headers: Record<string, string> = {};
    const token = this.token();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (!this.options.configured) {
      throw new FunnelApiError(
        0,
        null,
        'Este ambiente não tem a API do funil (environment.apiUrl).',
      );
    }
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      throw new FunnelApiError(0, null, `${method} ${path} não chegou à API: ${String(error)}`);
    }
    if (!response.ok) {
      const problem = (await response.json().catch(() => null)) as
        Schemas['HttpValidationProblemDetails'] | null;
      throw new FunnelApiError(
        response.status,
        problem,
        `${method} ${path} respondeu ${response.status}.`,
      );
    }
    onStatus?.(response.status);
    return (response.status === 204 ? undefined : await response.json()) as T;
  }
}

type ListParameters = NonNullable<operations['ListOpportunities']['parameters']['query']>;

/** Os modos se repetem na query (`workMode=Remote&workMode=Hybrid`), como a API os lê. */
function toSearchParams(query?: ListQuery): string {
  if (!query) return '';
  const parameters: ListParameters = {
    workMode: query.workModes.map((mode) => WORK_MODE_TO_API[mode]),
    search: query.search.trim() || undefined,
    sort: query.sort === 'fit' ? 'Fit' : 'Recent',
  };
  const params = new URLSearchParams();
  for (const mode of parameters.workMode ?? []) params.append('workMode', mode);
  if (parameters.search) params.set('search', parameters.search);
  if (parameters.sort) params.set('sort', parameters.sort);
  const text = params.toString();
  return text ? `?${text}` : '';
}

function toDuplicatePosting(posting: CatalogSchemas['DuplicatePostingView']): DuplicatePosting {
  return {
    postingId: posting.postingId,
    title: posting.title,
    company: posting.company,
    url: posting.url,
    location: posting.location,
    workMode: WORK_MODE_FROM_API[posting.workMode],
    level: posting.level,
    channel: posting.channel,
    origin: ORIGIN_FROM_API[posting.origin],
    publishedAt: posting.publishedAt ?? undefined,
    catalogedAt: posting.catalogedAt,
  };
}

function toJob(item: ApiOpportunity): Job {
  const stage = STATUS_TO_STAGE[item.status];
  // A lista não traz o histórico; basta a entrada no Status atual para os dias na etapa.
  const history = [{ stage: 'new' as Stage, at: item.createdAt }];
  if (item.appliedAt && stage !== 'applied') history.push({ stage: 'applied', at: item.appliedAt });
  if (stage !== 'new') history.push({ stage, at: item.statusEnteredAt });
  return {
    id: item.id,
    postingId: item.postingId,
    title: item.title,
    company: item.company,
    location: item.location,
    url: item.url,
    fit: item.fitScore ?? null,
    fitReason: item.fitReason ?? '',
    channel: item.channel,
    origin: ORIGIN_FROM_API[item.origin],
    terms: item.terms,
    workMode: WORK_MODE_FROM_API[item.workMode],
    level: item.level,
    international: item.international,
    salaryText: item.salaryText,
    publishedAt: item.publishedAt ?? undefined,
    stage,
    createdAt: item.createdAt,
    history,
    discardReason: item.discardReason ? REASON_FROM_API[item.discardReason] : undefined,
    appliedAt: item.appliedAt ?? undefined,
    followUpDue: item.followUpDue,
    followUpDueAt: item.followUpDueAt ?? undefined,
    lastFollowUpAt: item.lastFollowUpAt ?? undefined,
  };
}

export const FUNNEL_API = new InjectionToken<FunnelApi>('FunnelApi', {
  providedIn: 'root',
  factory: () => {
    const session = inject(FunnelSession);
    // Sem login, a requisição é anônima e a API responde com o Tenant de demonstração (ADR 0008).
    // Sem apiUrl o funil não tem de onde ler: a tela diz que a API não está disponível.
    return new HttpFunnelApi(session.apiUrl ?? '', () => (session.apiUrl ? session.token : null), {
      configured: session.apiUrl !== null,
    });
  },
});

/** O Dashboard responde a etapa como o Funnel a anuncia; Discarded fica fora da conversão. */
function toDashboardMetrics(summary: DashboardSchemas['DashboardSummary']): DashboardMetrics {
  return {
    computedAt: summary.computedAt,
    periodDays: summary.periodDays,
    applications: summary.applications,
    previousApplications: summary.previousApplications,
    responseWindowDays: summary.responseWindowDays,
    responseRate: summary.responseRate,
    conversion: summary.conversion.flatMap((row) => {
      const stage = STATUS_TO_STAGE[row.status];
      if (stage === 'discarded') return [];
      return [
        {
          stage,
          reached: row.reached,
          avgDays: row.averageDays === null ? undefined : Math.round(row.averageDays * 10) / 10,
          toNext: row.toNext ?? undefined,
        },
      ];
    }),
    responseByChannel: summary.responseByChannel.map((row) => ({
      channel: row.channel,
      rate: row.rate,
      applied: row.applied,
      responses: row.responses,
    })),
    fit: { advanced: rounded(summary.fit.advanced), discarded: rounded(summary.fit.discarded) },
    newPerDay: summary.newPerDay.map((day) => ({
      date: day.date,
      automatedSearch: day.automatedSearch,
      emailAlert: day.emailAlert,
      manual: day.manual,
    })),
    coverage: summary.coverage.map((term) => ({
      term: term.name,
      level: COVERAGE_FROM_API[term.coverage as CatalogSchemas['Coverage']] ?? 'toConfirm',
      postings: term.postings,
    })),
  };
}

function rounded(value: number | null): number | null {
  return value === null ? null : Math.round(value);
}
