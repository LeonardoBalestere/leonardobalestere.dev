import { Injectable, computed, inject, signal } from '@angular/core';
import {
  CoverageLevel,
  CuratedChannel,
  CuratedTerm,
  CurationOutcome,
  DashboardMetrics,
  MappingSuggestion,
  SuggestionDecision,
  DashboardSummary,
  DiscardReason,
  Job,
  ListQuery,
  NewPosting,
  Registration,
  DuplicateCandidate,
  DuplicateDecision,
  ReminderSettings,
  ReminderSettingsSave,
  Stage,
  Transition,
} from '../funnel.models';
import { FUNNEL_LIVE } from './funnel-live';
import { FUNNEL_API, FunnelApi, FunnelApiError, MovedJob } from './funnel-api';
import { FunnelSession } from './funnel-session';

/** As notas de uma Opportunity, lidas quando ela é aberta. */
export type NotesState =
  | { status: 'loading' }
  /** `unsaved`: o texto é o que o dono digitou e a API não aceitou. */
  | { status: 'loaded'; text: string; unsaved?: boolean }
  | { status: 'failed' };

/** O histórico de Transitions de uma Opportunity, lido quando ela é aberta. */
export type HistoryState =
  { status: 'loading' } | { status: 'loaded'; transitions: Transition[] } | { status: 'failed' };

/** Como terminou uma mudança de Status. */
export type MoveOutcome =
  /** A API aceitou; o card mostra a resposta dela. */
  | { kind: 'moved' }
  /** 409: a Opportunity mudou desde que a lista foi lida; o quadro foi recarregado. */
  | { kind: 'changedElsewhere' }
  /** 422: uma regra do funil recusou; o card voltou. */
  | { kind: 'refused'; reason: string }
  /** A sessão do dono terminou; nada foi enviado ou a API recusou o token, e o card voltou. */
  | { kind: 'sessionEnded' }
  /** Outra recusa ou falha de rede; o card voltou. */
  | { kind: 'failed' };

/** Como terminou o registro de um Follow-up. */
export type FollowUpOutcome =
  | { kind: 'recorded' }
  /** 422: a Opportunity não está em Applied nem Interview. */
  | { kind: 'refused'; reason: string }
  | { kind: 'sessionEnded' }
  | { kind: 'failed' };

/** Como terminou salvar os prazos; `failed` é recusa ou falha de rede. */
export type SettingsOutcome = ReminderSettingsSave | { kind: 'failed' };

/** Como terminou o processamento dos prazos. */
export type DeadlinesOutcome = { kind: 'processed'; discarded: number } | { kind: 'failed' };

/** Por que o quadro não carregou: 429 (limite da demonstração) ou a API não respondeu. */
export type LoadError =
  | 'rateLimited'
  | 'unavailable'
  /** A sessão do dono terminou: o quadro não mostra a demonstração no lugar do funil dele. */
  | 'sessionEnded'
  /** 403 para um usuário que entrou: a conta não tem um funil (Tenant). */
  | 'noFunnel';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Dias de calendário desde a última mudança de status (ontem = 1). */
export function daysInStage(job: Job, now = Date.now()): number {
  const last = new Date(job.history[job.history.length - 1].at);
  const today = new Date(now);
  const startOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.max(0, Math.round((+startOf(today) - +startOf(last)) / DAY_MS));
}

/** Os pares de possíveis duplicatas, como a tela os mostra. */
export type MetricsState =
  | { status: 'idle' | 'loading' }
  | { status: 'failed'; error: LoadError }
  | { status: 'loaded'; metrics: DashboardMetrics };

export type CurationState =
  | { status: 'idle' | 'loading' | 'failed' }
  | {
      status: 'loaded';
      suggestions: MappingSuggestion[];
      terms: CuratedTerm[];
      channels: CuratedChannel[];
    };

export type DuplicatesState =
  | { status: 'idle' | 'loading' | 'failed' }
  | { status: 'loaded'; candidates: DuplicateCandidate[] };

@Injectable({ providedIn: 'root' })
export class FunnelStore {
  private readonly session = inject(FunnelSession);
  /** O dono tinha entrado quando o funil abriu; sem isso, o quadro é a demonstração. */
  private readonly owner = this.session.signedIn;
  private readonly api = this.guarded(inject(FUNNEL_API));
  private readonly live = inject(FUNNEL_LIVE);
  private stopLive?: () => void;
  private readonly pendingArrivals = new Set<string>();
  private arrivalTimer?: ReturnType<typeof setTimeout>;
  private arrivalCount = 0;
  private loading?: Promise<void>;

  /** A demonstração, para quem não entrou: a API recusa escritas anônimas. */
  readonly demo = !this.owner;
  /** A sessão do dono terminou com o quadro aberto (venceu ou 401). */
  readonly sessionEnded = signal(false);
  /** Nada se edita na demonstração, nem depois que a sessão do dono termina. */
  readonly readOnly = computed(() => this.demo || this.sessionEnded());
  readonly jobs = signal<Job[]>([]);
  readonly loadError = signal<LoadError | null>(null);
  /** Filtro de modo, busca e ordem que a lista pede à API. */
  readonly query = signal<ListQuery>({ workModes: [], search: '', sort: 'recent' });
  /** Só a resposta mais recente vale; as anteriores, se chegarem depois, são ignoradas. */
  private listRequest = 0;
  readonly summary = signal<DashboardSummary | null>(null);
  /** Notas por Opportunity; ausente enquanto ninguém a abriu. */
  readonly notes = signal<Readonly<Record<string, NotesState>>>({});
  /** Histórico por Opportunity; ausente enquanto ninguém a abriu. */
  readonly histories = signal<Readonly<Record<string, HistoryState>>>({});
  /** Destaca no kanban as vagas que pedem Follow-up. */
  readonly highlightLate = signal(false);
  /** Os pares de possíveis duplicatas que o Catálogo espera o dono decidir. */
  readonly duplicates = signal<DuplicatesState>({ status: 'idle' });
  /** A taxonomia do Catálogo e as sugestões que esperam o dono; lidas com o quadro. */
  readonly curation = signal<CurationState>({ status: 'idle' });
  /** Quantas grafias e canais esperam curadoria; nulo enquanto não se sabe. */
  readonly pendingSuggestions = computed(() => {
    const state = this.curation();
    return state.status === 'loaded' ? state.suggestions.length : null;
  });
  /** Os números do painel, do serviço Dashboard; lidos quando o painel abre. */
  readonly metrics = signal<MetricsState>({ status: 'idle' });

  /** Os prazos do Tenant; nulos enquanto não chegam (ou se a leitura falhou). */
  readonly reminderSettings = signal<ReminderSettings | null>(null);

  /** O Follow-up Period de verdade; o do resumo de exemplo só até os prazos chegarem. */
  readonly returnDays = computed(
    () => this.reminderSettings()?.followUpDays ?? this.summary()?.reminders.returnDays ?? 7,
  );

  /** As que pedem Follow-up, pela regra do Funnel (a API diz quais). */
  readonly lateJobs = computed(() => this.jobs().filter((job) => job.followUpDue));

  readonly newJobsCount = computed(() => this.jobs().filter((job) => job.stage === 'new').length);

  /** As vagas que acabaram de chegar ao vivo; o kanban as destaca por `liveWaits.highlightMs`. */
  readonly arrived = signal<ReadonlySet<string>>(new Set());
  /** A última leva que chegou ao vivo; `seq` distingue duas levas do mesmo tamanho. */
  readonly arrival = signal<{ count: number; seq: number } | null>(null);
  /** Quanto juntar mensagens antes de reler a lista, e quanto tempo o destaque dura. */
  liveWaits = { batchMs: 500, highlightMs: 8000 };

  /** Carrega uma vez; se falhar, diz por quê e deixa tentar de novo. */
  load(): Promise<void> {
    if (this.demo && this.session.ended) {
      // Recarregou depois de a sessão vencer: dizer isso, não mostrar a demonstração.
      this.loadError.set('sessionEnded');
      return Promise.resolve();
    }
    this.loading ??= Promise.all([this.api.getJobs(this.query()), this.api.getSummary()]).then(
      ([jobs, summary]) => {
        this.jobs.set(jobs);
        this.summary.set(summary);
        this.loadError.set(null);
        void this.loadReminderSettings();
        void this.loadCuration();
        this.startLive();
      },
      (error: unknown) => {
        this.loading = undefined;
        this.loadError.set(this.loadErrorOf(error));
      },
    );
    return this.loading;
  }

  /** Lê a lista de novo, mesmo já carregada, com o filtro atual. */
  async reload(): Promise<void> {
    const request = ++this.listRequest;
    const jobs = await this.api.getJobs(this.query());
    if (request === this.listRequest) this.jobs.set(jobs);
  }

  /**
   * Conecta ao hub do Funnel uma vez, com o quadro carregado: cada vaga nova relê a lista (o hub
   * manda só o id) e fica destacada. Se a conexão cai, o quadro segue sem ela e, quando ela volta,
   * relê a lista, porque o que chegou nesse meio-tempo não é repetido.
   */
  private startLive(): void {
    if (this.stopLive) return;
    this.stopLive = this.live.connect({
      created: (message) => {
        this.pendingArrivals.add(message.opportunityId);
        clearTimeout(this.arrivalTimer);
        this.arrivalTimer = setTimeout(() => void this.takeArrivals(), this.liveWaits.batchMs);
      },
      reconnected: () => void this.reload().catch(() => undefined),
    });
  }

  private async takeArrivals(): Promise<void> {
    const ids = [...this.pendingArrivals];
    this.pendingArrivals.clear();
    try {
      await this.reload();
    } catch {
      return;
    }
    this.arrived.update((arrived) => new Set([...arrived, ...ids]));
    this.arrival.set({ count: ids.length, seq: ++this.arrivalCount });
    setTimeout(
      () =>
        this.arrived.update((arrived) => new Set([...arrived].filter((id) => !ids.includes(id)))),
      this.liveWaits.highlightMs,
    );
  }

  /** Muda o filtro, a busca ou a ordem e relê a lista; responde por que falhou, se falhou. */
  async setQuery(change: Partial<ListQuery>): Promise<LoadError | null> {
    this.query.update((query) => ({ ...query, ...change }));
    try {
      await this.reload();
      return null;
    } catch (error) {
      return this.loadErrorOf(error);
    }
  }

  private loadErrorOf(error: unknown): LoadError {
    const status = error instanceof FunnelApiError ? error.status : 0;
    if (status === 401 && this.owner) return 'sessionEnded';
    if (status === 403 && this.owner) return 'noFunnel';
    return status === 429 ? 'rateLimited' : 'unavailable';
  }

  /**
   * A API que o quadro usa, vigiada: se a sessão do dono venceu, nada é enviado (senão iria
   * anônimo e leria a demonstração); um 401 termina a sessão.
   */
  private guarded(api: FunnelApi): FunnelApi {
    const guard =
      <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
      async (...args: A): Promise<R> => {
        if (this.owner && !this.session.signedIn) {
          this.sessionEnded.set(true);
          throw new FunnelApiError(401, null, 'A sessão do dono terminou.');
        }
        try {
          return await call.apply(api, args);
        } catch (error) {
          if (this.owner && error instanceof FunnelApiError && error.status === 401) {
            this.session.end();
            this.sessionEnded.set(true);
          }
          throw error;
        }
      };
    return {
      getJobs: guard(api.getJobs),
      getNotes: guard(api.getNotes),
      getTransitions: guard(api.getTransitions),
      getSummary: guard(api.getSummary),
      getDashboard: guard(api.getDashboard),
      getSuggestions: guard(api.getSuggestions),
      decideSuggestion: guard(api.decideSuggestion),
      getTerms: guard(api.getTerms),
      getChannels: guard(api.getChannels),
      setCoverage: guard(api.setCoverage),
      mergeTerms: guard(api.mergeTerms),
      moveJob: guard(api.moveJob),
      saveNotes: guard(api.saveNotes),
      recordFollowUp: guard(api.recordFollowUp),
      registerPosting: guard(api.registerPosting),
      findByPosting: guard(api.findByPosting),
      getDuplicates: guard(api.getDuplicates),
      decideDuplicate: guard(api.decideDuplicate),
      getReminderSettings: guard(api.getReminderSettings),
      saveReminderSettings: guard(api.saveReminderSettings),
      processDeadlines: guard(api.processDeadlines),
    };
  }

  /** Lê os prazos; se falhar, o quadro segue e a tela de prazos oferece tentar de novo. */
  async loadReminderSettings(): Promise<boolean> {
    try {
      this.reminderSettings.set(await this.api.getReminderSettings());
      return true;
    } catch {
      return false;
    }
  }

  /** Salva os dois prazos e relê a lista, porque quem pede follow-up muda junto. */
  async saveReminderSettings(settings: ReminderSettings): Promise<SettingsOutcome> {
    let result: ReminderSettingsSave;
    try {
      result = await this.api.saveReminderSettings(settings);
    } catch {
      return { kind: 'failed' };
    }
    if (result.kind === 'saved') {
      this.reminderSettings.set(result.settings);
      await this.reload().catch(() => undefined);
    }
    return result;
  }

  /** Descarta agora as vagas sem resposta no prazo e relê a lista se alguma saiu. */
  async processDeadlines(): Promise<DeadlinesOutcome> {
    try {
      const discarded = await this.api.processDeadlines();
      if (discarded.length) await this.reload().catch(() => undefined);
      return { kind: 'processed', discarded: discarded.length };
    } catch {
      return { kind: 'failed' };
    }
  }

  isLate(job: Job): boolean {
    return job.followUpDue;
  }

  /** Registra que o dono cobrou a empresa: o card deixa de pedir Follow-up, sem recarregar. */
  async followUp(id: string): Promise<FollowUpOutcome> {
    try {
      const followedUp = await this.api.recordFollowUp(id);
      const current = this.jobs().find((job) => job.id === id);
      if (current) {
        this.replace({
          ...current,
          followUpDue: Date.parse(followedUp.followUpDueAt) <= Date.now(),
          followUpDueAt: followedUp.followUpDueAt,
          lastFollowUpAt: followedUp.lastFollowUpAt,
        });
      }
      return { kind: 'recorded' };
    } catch (error) {
      return writeRefusal(error, this.owner);
    }
  }

  /**
   * Muda o status: o card muda na hora e depois mostra o que a API aceitou, ou volta se ela
   * recusar. Descartar exige motivo.
   */
  async move(id: string, stage: Stage, reason?: DiscardReason): Promise<MoveOutcome> {
    if (stage === 'discarded' && !reason) {
      throw new Error('Descartar uma vaga exige motivo.');
    }
    const before = this.jobs().find((job) => job.id === id);
    if (!before || before.stage === stage) return { kind: 'moved' };
    const at = new Date().toISOString();
    this.replace({
      ...before,
      stage,
      history: [...before.history, { stage, at }],
      discardReason: stage === 'discarded' ? reason : undefined,
      nextInterview: stage === 'interview' ? before.nextInterview : undefined,
      // Entrar num Status reinicia o prazo ou o encerra; a resposta da API diz como ficou.
      followUpDue: false,
      followUpDueAt: undefined,
    });
    try {
      const moved = await this.api.moveJob(id, stage, reason);
      const current = this.jobs().find((job) => job.id === id);
      if (current) this.replace(withAnswer(current, moved));
      if (this.histories()[id]) void this.openHistory(id, { refresh: true });
      return { kind: 'moved' };
    } catch (error) {
      const status = error instanceof FunnelApiError ? error.status : 0;
      if (status === 409) {
        await this.reload().catch(() => this.replace(before));
        return { kind: 'changedElsewhere' };
      }
      this.replace(before);
      return writeRefusal(error, this.owner);
    }
  }

  /**
   * Adiciona uma vaga à mão: o Catálogo a registra e o Funnel cria a Opportunity ao consumir o
   * evento, cerca de um segundo depois (ADR 0002). Até o tempo real chegar, a tela espera por ela
   * relendo a lista, e responde `pending` se ela não chegar em `registrationWaits`.
   */
  async register(posting: NewPosting): Promise<Registration> {
    const startedAt = Date.now();
    const registration = await this.api.registerPosting(posting);
    if (registration.kind === 'invalid') return registration;
    let job: Job | null = null;
    for (const wait of this.registrationWaits) {
      await new Promise((resolve) => setTimeout(resolve, wait));
      job = await this.api.findByPosting(registration.postingId);
      if (job) break;
    }
    await this.reload().catch(() => undefined);
    if (!job) return { kind: 'pending' };
    // O Catálogo não tem as vagas que entraram pelo endpoint provisório do Funnel: ele responde
    // 201, e a Opportunity que o funil já tinha é bem mais velha que este registro.
    const existing =
      registration.kind === 'existing' ||
      Date.parse(job.createdAt) < startedAt - FunnelStore.OLDER_THAN_THIS_REGISTRATION_MS;
    return { kind: existing ? 'existing' : 'created', id: job.id };
  }

  /** Lê os pares pendentes do Catálogo; a demonstração não tem nenhum. */
  /** Lê os números do painel; os já lidos ficam na tela enquanto a nova leitura não chega. */
  async loadMetrics(): Promise<void> {
    if (this.metrics().status !== 'loaded') this.metrics.set({ status: 'loading' });
    try {
      this.metrics.set({ status: 'loaded', metrics: await this.api.getDashboard() });
    } catch (error) {
      this.metrics.set({ status: 'failed', error: this.loadErrorOf(error) });
    }
  }

  /** Lê as sugestões, os termos e os canais; os já lidos ficam enquanto a nova leitura não chega. */
  async loadCuration(): Promise<void> {
    if (this.curation().status !== 'loaded') this.curation.set({ status: 'loading' });
    try {
      const [suggestions, terms, channels] = await Promise.all([
        this.api.getSuggestions(),
        this.api.getTerms(),
        this.api.getChannels(),
      ]);
      this.curation.set({ status: 'loaded', suggestions, terms, channels });
    } catch {
      this.curation.set({ status: 'failed' });
    }
  }

  /** Decide uma sugestão e relê a curadoria; responde 'failed' se a API não chegou a responder. */
  decideSuggestion(
    suggestion: MappingSuggestion,
    decision: SuggestionDecision,
  ): Promise<CurationOutcome | 'failed'> {
    return this.curate(() => this.api.decideSuggestion(suggestion, decision));
  }

  setCoverage(
    termId: string,
    coverage: CoverageLevel,
    evidence: string,
  ): Promise<CurationOutcome | 'failed'> {
    return this.curate(() => this.api.setCoverage(termId, coverage, evidence));
  }

  mergeTerms(termId: string, intoTermId: string): Promise<CurationOutcome | 'failed'> {
    return this.curate(() => this.api.mergeTerms(termId, intoTermId));
  }

  private async curate(write: () => Promise<CurationOutcome>): Promise<CurationOutcome | 'failed'> {
    let outcome: CurationOutcome;
    try {
      outcome = await write();
    } catch {
      return 'failed';
    }
    await this.loadCuration();
    return outcome;
  }

  async loadDuplicates(): Promise<void> {
    if (this.duplicates().status !== 'loaded') this.duplicates.set({ status: 'loading' });
    try {
      this.duplicates.set({ status: 'loaded', candidates: await this.api.getDuplicates() });
    } catch {
      this.duplicates.set({ status: 'failed' });
    }
  }

  /**
   * Decide um par. Depois de juntar, o Funnel descarta como Duplicate a Opportunity que ficou para
   * trás ao consumir o evento do Catálogo; a tela espera por isso, como no registro, e relê o quadro.
   */
  async decideDuplicate(
    id: string,
    decision: DuplicateDecision,
  ): Promise<'decided' | 'alreadyDecided' | 'failed'> {
    let result: Awaited<ReturnType<FunnelApi['decideDuplicate']>>;
    try {
      result = await this.api.decideDuplicate(id, decision);
    } catch {
      return 'failed';
    }
    this.duplicates.update((state) =>
      state.status === 'loaded'
        ? { ...state, candidates: state.candidates.filter((candidate) => candidate.id !== id) }
        : state,
    );
    if (result.kind === 'alreadyDecided') return 'alreadyDecided';
    if (result.kind === 'merged') {
      for (const wait of this.registrationWaits) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        const left = await this.api.findByPosting(result.aliasPostingId).catch(() => null);
        if (!left || left.stage === 'discarded') break;
      }
      await this.reload().catch(() => undefined);
    }
    return 'decided';
  }

  /** As pausas, em ms, antes de cada procura pela Opportunity de uma vaga registrada (~12 s). */
  registrationWaits: readonly number[] = [300, 700, 1000, 1500, 2000, 3000, 3500];

  private static readonly OLDER_THAN_THIS_REGISTRATION_MS = 60_000;

  private replace(changed: Job): void {
    this.jobs.update((jobs) => jobs.map((job) => (job.id === changed.id ? changed : job)));
  }

  /** Lê o histórico ao abrir a Opportunity, e de novo depois de uma mudança de Status. */
  async openHistory(id: string, options = { refresh: false }): Promise<void> {
    const current = this.histories()[id]?.status;
    if (!options.refresh && (current === 'loading' || current === 'loaded')) return;
    if (current !== 'loaded') this.setHistory(id, { status: 'loading' });
    try {
      this.setHistory(id, { status: 'loaded', transitions: await this.api.getTransitions(id) });
    } catch {
      this.setHistory(id, { status: 'failed' });
    }
  }

  private setHistory(id: string, state: HistoryState): void {
    this.histories.update((histories) => ({ ...histories, [id]: state }));
  }

  /** Lê as notas ao abrir a Opportunity; uma leitura que falhou pode ser tentada de novo. */
  async openNotes(id: string): Promise<void> {
    const current = this.notes()[id]?.status;
    if (current === 'loading' || current === 'loaded') return;
    this.setNotes(id, { status: 'loading' });
    try {
      this.setNotes(id, { status: 'loaded', text: await this.api.getNotes(id) });
    } catch {
      this.setNotes(id, { status: 'failed' });
    }
  }

  /**
   * Só depois de uma leitura bem-sucedida, para não apagar notas que a tela não viu. Se a API não
   * aceitar, o texto digitado fica, marcado como não salvo. Responde se salvou.
   */
  async saveNotes(id: string, text: string): Promise<boolean> {
    if (this.notes()[id]?.status !== 'loaded') throw new Error('As notas ainda não foram lidas.');
    this.setNotes(id, { status: 'loaded', text });
    try {
      await this.api.saveNotes(id, text);
      return true;
    } catch {
      this.setNotes(id, { status: 'loaded', text, unsaved: true });
      return false;
    }
  }

  private setNotes(id: string, state: NotesState): void {
    this.notes.update((notes) => ({ ...notes, [id]: state }));
  }
}

/**
 * Traduz o erro de uma escrita: 401 do dono encerra a sessão, 422 é uma regra do funil que
 * recusou (com o motivo da API) e o resto é falha.
 */
function writeRefusal(
  error: unknown,
  owner: boolean,
): { kind: 'sessionEnded' } | { kind: 'refused'; reason: string } | { kind: 'failed' } {
  if (!(error instanceof FunnelApiError)) return { kind: 'failed' };
  if (error.status === 401 && owner) return { kind: 'sessionEnded' };
  if (error.status === 422) {
    return { kind: 'refused', reason: error.problem?.detail ?? error.problem?.title ?? '' };
  }
  return { kind: 'failed' };
}

/**
 * O card como a API respondeu: Status, Discard Reason, data de aplicação e Follow-up (só o Funnel
 * sabe quando volta a pedir um: uma Correction conta da primeira entrada no Status).
 */
function withAnswer(job: Job, moved: MovedJob): Job {
  const history = job.history.map((step, index) =>
    index === job.history.length - 1
      ? { stage: moved.stage, at: moved.statusEnteredAt ?? step.at }
      : step,
  );
  if (moved.appliedAt && !history.some((step) => step.stage === 'applied')) {
    history.push({ stage: 'applied', at: moved.appliedAt });
    history.sort((a, b) => a.at.localeCompare(b.at));
  }
  return {
    ...job,
    stage: moved.stage,
    discardReason: moved.discardReason,
    appliedAt: moved.appliedAt,
    history,
    followUpDue: moved.followUpDue ?? false,
    followUpDueAt: moved.followUpDueAt,
  };
}
