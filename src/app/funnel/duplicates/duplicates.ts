import { Component, computed, inject, signal } from '@angular/core';
import { FunnelStore } from '../data/funnel-store';
import { FunnelSession } from '../data/funnel-session';
import { injectFunnelText } from '../funnel.i18n';
import { DuplicateCandidate, DuplicateDecision, DuplicatePosting } from '../funnel.models';

/**
 * Os Duplicate Candidates do Catálogo, lado a lado: o dono junta (a mesma vaga) ou marca como
 * vagas diferentes. Na demonstração, a lista vem vazia e as decisões ficam desligadas.
 */
@Component({
  selector: 'app-duplicates',
  templateUrl: './duplicates.html',
  styleUrl: './duplicates.scss',
})
export class Duplicates {
  protected readonly store = inject(FunnelStore);
  protected readonly session = inject(FunnelSession);
  protected readonly t = injectFunnelText();
  protected readonly text = computed(() => this.t().duplicates);
  /** O par que está sendo decidido; os botões dele ficam ocupados. */
  protected readonly deciding = signal<string | null>(null);
  protected readonly notice = signal('');
  protected readonly candidates = computed(() => {
    const state = this.store.duplicates();
    return state.status === 'loaded' ? state.candidates : [];
  });

  constructor() {
    void this.store.loadDuplicates();
  }

  protected async decide(
    candidate: DuplicateCandidate,
    decision: DuplicateDecision,
  ): Promise<void> {
    this.deciding.set(candidate.id);
    this.notice.set('');
    const outcome = await this.store.decideDuplicate(candidate.id, decision);
    this.deciding.set(null);
    const text = this.text();
    this.notice.set(
      outcome === 'failed'
        ? text.failed
        : outcome === 'alreadyDecided'
          ? text.alreadyDecided
          : decision === 'merge'
            ? text.merged
            : text.markedDistinct,
    );
  }

  protected postings(
    candidate: DuplicateCandidate,
  ): { label: string; posting: DuplicatePosting }[] {
    const text = this.text();
    return [
      { label: text.existing, posting: candidate.existing },
      { label: text.newer, posting: candidate.new },
    ];
  }

  protected date(iso: string): string {
    return new Intl.DateTimeFormat(this.t().locale, { dateStyle: 'medium' }).format(new Date(iso));
  }
}
