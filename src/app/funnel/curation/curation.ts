import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FunnelStore } from '../data/funnel-store';
import { injectFunnelText } from '../funnel.i18n';
import {
  COVERAGE_LEVELS,
  CoverageLevel,
  CuratedTerm,
  CurationOutcome,
  MappingSuggestion,
  SuggestionDecision,
} from '../funnel.models';

/** Um rascunho da Coverage e da Evidence de um termo, enquanto o dono edita. */
interface TermDraft {
  coverage: CoverageLevel;
  evidence: string;
}

/**
 * A curadoria do Catálogo: as grafias e os canais que a busca trouxe e a taxonomia não conhece,
 * dos mais frequentes aos menos, para criar, juntar a um que já existe ou ignorar; e os termos,
 * com a Coverage e a Evidence do currículo, editáveis, e a junção de dois termos. Na
 * demonstração, só leitura.
 */
@Component({
  selector: 'app-curation',
  imports: [FormsModule],
  templateUrl: './curation.html',
  styleUrl: './curation.scss',
})
export class Curation {
  protected readonly store = inject(FunnelStore);
  protected readonly t = injectFunnelText();
  protected readonly text = computed(() => this.t().curation);
  protected readonly levels = COVERAGE_LEVELS;
  /** A chave da sugestão ou do termo sendo gravado; os botões dele ficam ocupados. */
  protected readonly busy = signal<string | null>(null);
  protected readonly notice = signal('');
  /** O alvo escolhido para juntar cada sugestão, por chave. */
  protected readonly mapTargets = signal<Readonly<Record<string, string>>>({});
  /** Os rascunhos dos termos em edição, por id. */
  protected readonly drafts = signal<Readonly<Record<string, TermDraft>>>({});
  /** O termo a juntar e o escolhido para ficar, enquanto o dono confirma. */
  protected readonly merging = signal<{ termId: string; intoTermId: string } | null>(null);

  protected readonly loaded = computed(() => {
    const state = this.store.curation();
    return state.status === 'loaded' ? state : null;
  });

  constructor() {
    void this.store.loadCuration();
  }

  protected key(suggestion: MappingSuggestion): string {
    return `${suggestion.kind}:${suggestion.rawValue}`;
  }

  /** Os alvos possíveis de uma sugestão: termos para uma grafia, canais para um canal. */
  protected targets(suggestion: MappingSuggestion): { id: string; name: string }[] {
    const state = this.loaded();
    if (!state) return [];
    return suggestion.kind === 'term' ? state.terms : state.channels;
  }

  /** O nome com que "Criar" cria: a proposta da busca ou a própria grafia. */
  protected newName(suggestion: MappingSuggestion): string {
    return suggestion.suggestedNewName ?? suggestion.rawValue;
  }

  protected setMapTarget(suggestion: MappingSuggestion, targetId: string): void {
    this.mapTargets.update((targets) => ({ ...targets, [this.key(suggestion)]: targetId }));
  }

  /** Aceita a proposta da busca com um clique: juntar ao alvo sugerido ou criar com o nome. */
  protected accept(suggestion: MappingSuggestion): Promise<void> {
    return this.decide(
      suggestion,
      suggestion.suggestedTarget
        ? { action: 'map', targetId: suggestion.suggestedTarget.id }
        : { action: 'approve', name: this.newName(suggestion) },
    );
  }

  protected create(suggestion: MappingSuggestion): Promise<void> {
    return this.decide(suggestion, { action: 'approve', name: this.newName(suggestion) });
  }

  protected map(suggestion: MappingSuggestion): Promise<void> {
    const targetId = this.mapTargets()[this.key(suggestion)];
    if (!targetId) return Promise.resolve();
    return this.decide(suggestion, { action: 'map', targetId });
  }

  protected ignore(suggestion: MappingSuggestion): Promise<void> {
    return this.decide(suggestion, { action: 'ignore' });
  }

  protected draft(term: CuratedTerm): TermDraft {
    return this.drafts()[term.id] ?? { coverage: term.coverage, evidence: term.evidence };
  }

  protected edit(term: CuratedTerm, change: Partial<TermDraft>): void {
    this.drafts.update((drafts) => ({ ...drafts, [term.id]: { ...this.draft(term), ...change } }));
  }

  protected changed(term: CuratedTerm): boolean {
    const draft = this.drafts()[term.id];
    return !!draft && (draft.coverage !== term.coverage || draft.evidence !== term.evidence);
  }

  protected async save(term: CuratedTerm): Promise<void> {
    const draft = this.draft(term);
    await this.run(term.id, () => this.store.setCoverage(term.id, draft.coverage, draft.evidence));
    this.drafts.update(({ [term.id]: _, ...rest }) => rest);
  }

  protected startMerge(term: CuratedTerm, intoTermId: string): void {
    this.merging.set(intoTermId ? { termId: term.id, intoTermId } : null);
  }

  protected nameOf(termId: string): string {
    return this.loaded()?.terms.find((term) => term.id === termId)?.name ?? termId;
  }

  protected async confirmMerge(): Promise<void> {
    const merging = this.merging();
    if (!merging) return;
    await this.run(merging.termId, () => this.store.mergeTerms(merging.termId, merging.intoTermId));
    this.merging.set(null);
  }

  private decide(suggestion: MappingSuggestion, decision: SuggestionDecision): Promise<void> {
    return this.run(this.key(suggestion), () => this.store.decideSuggestion(suggestion, decision));
  }

  private async run(key: string, write: () => Promise<CurationOutcome | 'failed'>): Promise<void> {
    this.busy.set(key);
    this.notice.set('');
    const outcome = await write();
    this.busy.set(null);
    this.notice.set(this.text().outcomes[outcome]);
  }
}
