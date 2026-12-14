import { Injectable, computed, inject, signal } from '@angular/core';
import {
  DashboardSummary,
  DiscardReason,
  Job,
  ListQuery,
  NewPosting,
  Registration,
  Stage,
  Transition,
} from '../funnel.models';
import { FUNNEL_API, FunnelApiError, MovedJob } from './funnel-api';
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
  /** Outra recusa ou falha de rede; o card voltou. */
  | { kind: 'failed' };

/** Por que o quadro não carregou: 429 (limite da demonstração) ou a API não respondeu. */
export type LoadError = 'rateLimited' | 'unavailable';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Dias de calendário desde a última mudança de status (ontem = 1). */
export function daysInStage(job: Job, now = Date.now()): number {
  const last = new Date(job.history[job.history.length - 1].at);
  const today = new Date(now);
  const startOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.max(0, Math.round((+startOf(today) - +startOf(last)) / DAY_MS));
}

@Injectable({ providedIn: 'root' })
export class FunnelStore {
  private readonly api = inject(FUNNEL_API);
  private loading?: Promise<void>;

  /** Sem login, o quadro é a demonstração: a API recusa escritas anônimas. */
  readonly readOnly = !inject(FunnelSession).signedIn;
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
  /** Destaca no kanban as vagas aplicadas sem retorno. */
  readonly highlightLate = signal(false);

  readonly returnDays = computed(() => this.summary()?.reminders.returnDays ?? 7);

  readonly lateJobs = computed(() =>
    this.jobs().filter((job) => job.stage === 'applied' && daysInStage(job) > this.returnDays()),
  );

  readonly newJobsCount = computed(() => this.jobs().filter((job) => job.stage === 'new').length);

  /** Carrega uma vez; se falhar, diz por quê e deixa tentar de novo. */
  load(): Promise<void> {
    this.loading ??= Promise.all([this.api.getJobs(this.query()), this.api.getSummary()]).then(
      ([jobs, summary]) => {
        this.jobs.set(jobs);
        this.summary.set(summary);
        this.loadError.set(null);
      },
      (error: unknown) => {
        this.loading = undefined;
        const status = error instanceof FunnelApiError ? error.status : 0;
        this.loadError.set(status === 429 ? 'rateLimited' : 'unavailable');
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

  /** Muda o filtro, a busca ou a ordem e relê a lista; responde por que falhou, se falhou. */
  async setQuery(change: Partial<ListQuery>): Promise<LoadError | null> {
    this.query.update((query) => ({ ...query, ...change }));
    try {
      await this.reload();
      return null;
    } catch (error) {
      const status = error instanceof FunnelApiError ? error.status : 0;
      return status === 429 ? 'rateLimited' : 'unavailable';
    }
  }

  isLate(job: Job): boolean {
    return job.stage === 'applied' && daysInStage(job) > this.returnDays();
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
      if (status === 422 && error instanceof FunnelApiError) {
        return { kind: 'refused', reason: error.problem?.detail ?? error.problem?.title ?? '' };
      }
      return { kind: 'failed' };
    }
  }

  /** Adiciona uma vaga à mão e relê a lista, que é uma requisição só. */
  async register(posting: NewPosting): Promise<Registration> {
    const result = await this.api.registerPosting(posting);
    if (result.kind !== 'invalid') await this.reload();
    return result;
  }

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

/** O card como a API respondeu: Status, Discard Reason e data de aplicação. */
function withAnswer(job: Job, moved: MovedJob): Job {
  const history = job.history.map((step, index) =>
    index === job.history.length - 1 ? { ...step, stage: moved.stage } : step,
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
  };
}
