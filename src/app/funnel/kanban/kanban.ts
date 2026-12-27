import { Component, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FunnelStore } from '../data/funnel-store';
import {
  DiscardReason,
  Job,
  ListQuery,
  STAGES,
  Stage,
  WORK_MODES,
  WorkMode,
  isCorrection,
} from '../funnel.models';
import { injectFunnelText } from '../funnel.i18n';
import { JobCard } from './job-card';
import { JobDrawer } from './job-drawer';
import { DiscardDialog } from './discard-dialog';
import { CorrectionDialog } from './correction-dialog';

const STAGE_COLORS: Record<Stage, string> = {
  new: 'var(--text-faint)',
  toApply: 'var(--blue)',
  applied: 'var(--purple-light)',
  interview: 'var(--amber)',
  offer: 'var(--green)',
  accepted: 'var(--green)',
  discarded: 'var(--red)',
};

@Component({
  selector: 'app-kanban',
  imports: [JobCard, JobDrawer, DiscardDialog, CorrectionDialog],
  templateUrl: './kanban.html',
  styleUrl: './kanban.scss',
})
export class Kanban implements OnDestroy {
  protected readonly store = inject(FunnelStore);
  protected readonly t = injectFunnelText();
  protected readonly colors = STAGE_COLORS;
  protected readonly fitOptions = [0, 70, 80];

  /** Espera o dono parar de digitar antes de pedir a busca à API. */
  static readonly SEARCH_DEBOUNCE_MS = 300;
  protected readonly workModes = WORK_MODES;
  protected readonly channel = signal('');
  protected readonly minFit = signal(0);

  protected readonly overStage = signal<Stage | null>(null);
  protected readonly selectedId = signal<string | null>(null);
  protected readonly pendingDiscard = signal<Job | null>(null);
  protected readonly pendingCorrection = signal<{ job: Job; stage: Stage } | null>(null);
  protected readonly toast = signal('');
  private draggedId: string | null = null;
  private toastTimer?: ReturnType<typeof setTimeout>;
  private searchTimer?: ReturnType<typeof setTimeout>;

  protected readonly channels = computed(() =>
    [...new Set(this.store.jobs().map((job) => job.channel))].sort(),
  );

  /** Canal e fit mínimo ficam no navegador: a API não filtra por eles. */
  protected readonly filtered = computed(() => {
    const channel = this.channel();
    const minFit = this.minFit();
    return this.store
      .jobs()
      .filter(
        (job) => (job.fit === null || job.fit >= minFit) && (!channel || job.channel === channel),
      );
  });

  /** A ordem é a da API (busca, modo e ordem são dela). */
  protected readonly columns = computed(() => {
    const jobs = this.filtered();
    return STAGES.map((stage) => ({
      stage,
      jobs: jobs.filter((job) => job.stage === stage),
    }));
  });

  protected readonly selected = computed(
    () => this.store.jobs().find((job) => job.id === this.selectedId()) ?? null,
  );

  constructor() {
    // Avisa cada leva que chega ao vivo enquanto o kanban está aberto, não as de antes.
    const seen = untracked(this.store.arrival)?.seq ?? 0;
    effect(() => {
      const arrival = this.store.arrival();
      if (arrival && arrival.seq > seen) {
        untracked(() => this.showToast(this.t().kanban.arrived(arrival.count)));
      }
    });
    // ?open=<id> abre uma Opportunity assim que a lista a tiver (ex.: depois de adicionar uma vaga).
    const route = inject(ActivatedRoute);
    const router = inject(Router);
    const params = route.snapshot.queryParamMap;
    const openId = params.get('open');
    const registered = params.get('registered');
    if (registered === 'pending') {
      this.showToast(this.t().newPosting.pending);
      void router.navigate([], { relativeTo: route, queryParams: {}, replaceUrl: true });
    }
    if (!openId) return;
    const opener = effect(() => {
      const job = this.store.jobs().find((j) => j.id === openId);
      if (!job) return;
      opener.destroy();
      this.open(job);
      if (registered === 'new') this.showToast(this.t().newPosting.added(job.company));
      if (registered === 'existing') this.showToast(this.t().newPosting.alreadyThere(job.company));
      void router.navigate([], { relativeTo: route, queryParams: {}, replaceUrl: true });
    });
  }

  ngOnDestroy(): void {
    this.store.highlightLate.set(false);
    clearTimeout(this.toastTimer);
    clearTimeout(this.searchTimer);
  }

  protected onSearch(event: Event): void {
    const search = (event.target as HTMLInputElement).value;
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(
      () => void this.updateList({ search }),
      Kanban.SEARCH_DEBOUNCE_MS,
    );
  }

  protected toggleWorkMode(mode: WorkMode): void {
    const current = this.store.query().workModes;
    const workModes = current.includes(mode)
      ? current.filter((m) => m !== mode)
      : WORK_MODES.filter((m) => m === mode || current.includes(m));
    void this.updateList({ workModes });
  }

  protected onChannel(event: Event): void {
    this.channel.set((event.target as HTMLSelectElement).value);
  }

  protected onMinFit(event: Event): void {
    this.minFit.set(Number((event.target as HTMLSelectElement).value));
  }

  protected onSort(event: Event): void {
    void this.updateList({ sort: (event.target as HTMLSelectElement).value as ListQuery['sort'] });
  }

  private async updateList(change: Partial<ListQuery>): Promise<void> {
    const error = await this.store.setQuery(change);
    if (error) this.showToast(this.t().workspace[error]);
  }

  protected onDragStart(event: DragEvent, job: Job): void {
    if (this.store.readOnly() || job.stage === 'discarded') return;
    this.draggedId = job.id;
    event.dataTransfer?.setData('text/plain', String(job.id));
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  protected onDragEnd(): void {
    this.draggedId = null;
    this.overStage.set(null);
  }

  protected onDragOver(event: DragEvent, stage: Stage): void {
    if (this.draggedId === null) return;
    event.preventDefault();
    this.overStage.set(stage);
  }

  protected onDrop(event: DragEvent, stage: Stage): void {
    event.preventDefault();
    this.overStage.set(null);
    const job = this.store.jobs().find((j) => j.id === this.draggedId);
    this.draggedId = null;
    if (job) this.requestMove(job, stage);
  }

  /**
   * Descartar abre o diálogo de motivo; voltar a um Status anterior pede confirmação (Correction);
   * as demais etapas mudam direto. Uma vaga descartada só sai pelo "Reabrir" do painel.
   */
  protected requestMove(job: Job, stage: Stage): void {
    if (this.store.readOnly() || job.stage === stage || job.stage === 'discarded') return;
    if (stage === 'discarded') {
      this.pendingDiscard.set(job);
      return;
    }
    if (isCorrection(job.stage, stage)) {
      this.pendingCorrection.set({ job, stage });
      return;
    }
    void this.move(job, stage);
  }

  protected confirmCorrection(): void {
    const pending = this.pendingCorrection();
    this.pendingCorrection.set(null);
    if (pending) void this.move(pending.job, pending.stage);
  }

  /** Reabre no Status de antes do descarte, que o painel leu do histórico. */
  protected reopen(job: Job, stage: Stage): void {
    if (this.store.readOnly() || job.stage !== 'discarded') return;
    void this.move(job, stage);
  }

  protected confirmDiscard(reason: DiscardReason): void {
    const job = this.pendingDiscard();
    this.pendingDiscard.set(null);
    if (job) void this.move(job, 'discarded', reason);
  }

  protected open(job: Job): void {
    this.selectedId.set(job.id);
    void this.store.openNotes(job.id);
    void this.store.openHistory(job.id);
  }

  protected async saveNotes(job: Job, notes: string): Promise<void> {
    const saved = await this.store.saveNotes(job.id, notes);
    this.showToast(saved ? this.t().job.notesSaved : this.t().job.notesUnsaved);
  }

  protected async followUp(job: Job): Promise<void> {
    const outcome = await this.store.followUp(job.id);
    const text = this.t().kanban;
    switch (outcome.kind) {
      case 'recorded':
        return this.showToast(text.followedUp(job.company));
      case 'refused':
        return this.showToast(text.followUpRefused(job.company, outcome.reason));
      case 'sessionEnded':
        return this.showToast(this.t().workspace.sessionEnded);
      case 'failed':
        return this.showToast(text.followUpFailed(job.company));
    }
  }

  /** O aviso só sai depois da resposta da API. */
  private async move(job: Job, stage: Stage, reason?: DiscardReason): Promise<void> {
    const from = this.t().stages[job.stage];
    const outcome = await this.store.move(job.id, stage, reason);
    const text = this.t().kanban;
    switch (outcome.kind) {
      case 'moved':
        return this.showToast(text.moved(job.company, from, this.t().stages[stage]));
      case 'changedElsewhere':
        return this.showToast(text.changedElsewhere(job.company));
      case 'refused':
        return this.showToast(text.refused(job.company, outcome.reason));
      case 'sessionEnded':
        return this.showToast(this.t().workspace.sessionEnded);
      case 'failed':
        return this.showToast(text.moveFailed(job.company));
    }
  }

  private showToast(message: string): void {
    this.toast.set(message);
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.set(''), 2400);
  }
}
