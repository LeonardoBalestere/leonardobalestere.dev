import { TestBed } from '@angular/core/testing';
import { Curation } from './curation';
import { FUNNEL_API, FunnelApi } from '../data/funnel-api';
import { FunnelStore } from '../data/funnel-store';
import { fakeFunnelApi } from '../data/funnel-testing';
import { CuratedTerm, MappingSuggestion, SuggestionDecision } from '../funnel.models';

describe('Curation', () => {
  afterEach(() => sessionStorage.clear());

  function signIn() {
    sessionStorage.setItem(
      'funnel.accessToken',
      JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }),
    );
  }

  const dotnet: CuratedTerm = {
    id: 't-dotnet',
    name: '.NET',
    category: 'Platform',
    spellings: ['.net', 'dotnet'],
    coverage: 'has',
    evidence: 'Eight years',
    postings: 30,
  };
  const kafka: CuratedTerm = {
    id: 't-kafka',
    name: 'Kafka',
    category: '',
    spellings: [],
    coverage: 'toConfirm',
    evidence: '',
    postings: 4,
  };
  const known: MappingSuggestion = {
    kind: 'term',
    rawValue: 'Dot Net Core',
    occurrences: 9,
    suggestedTarget: { id: 't-dotnet', name: '.NET' },
  };
  const unknown: MappingSuggestion = {
    kind: 'channel',
    rawValue: 'remotar.com.br',
    occurrences: 2,
    suggestedNewName: 'Remotar',
  };

  async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function render(api: FunnelApi) {
    TestBed.configureTestingModule({
      imports: [Curation],
      providers: [{ provide: FUNNEL_API, useValue: api }],
    });
    const store = TestBed.inject(FunnelStore);
    const fixture = TestBed.createComponent(Curation);
    await settle(fixture);
    return { fixture, root: fixture.nativeElement as HTMLElement, store };
  }

  /** Uma API cuja curadoria muda com as decisões, como o Catálogo. */
  function curatingApi() {
    let suggestions = [known, unknown];
    let terms = [dotnet, kafka];
    const decisions: { suggestion: string; decision: SuggestionDecision }[] = [];
    const coverages: unknown[][] = [];
    const merges: string[][] = [];
    const api = fakeFunnelApi([], {
      getSuggestions: async () => suggestions,
      getTerms: async () => terms,
      getChannels: async () => [{ id: 'c-linkedin', name: 'LinkedIn', aliases: [] }],
      decideSuggestion: async (suggestion, decision) => {
        decisions.push({ suggestion: suggestion.rawValue, decision });
        suggestions = suggestions.filter((s) => s.rawValue !== suggestion.rawValue);
        return 'done';
      },
      setCoverage: async (...args) => {
        coverages.push(args);
        return 'done';
      },
      mergeTerms: async (termId, intoTermId) => {
        merges.push([termId, intoTermId]);
        terms = terms.filter((term) => term.id !== termId);
        return 'done';
      },
    });
    return { api, decisions, coverages, merges };
  }

  const suggestion = (root: HTMLElement, raw: string) =>
    root.querySelector<HTMLElement>(`.suggestion[aria-label="${raw}"]`)!;
  const term = (root: HTMLElement, name: string) =>
    root.querySelector<HTMLElement>(`.term[aria-label="${name}"]`);

  it('lists the pending suggestions, most occurrences first, with the search proposal', async () => {
    signIn();
    const { root } = await render(curatingApi().api);

    const rows = [...root.querySelectorAll('.suggestion')].map((row) =>
      row.getAttribute('aria-label'),
    );
    expect(rows).toEqual(['Dot Net Core', 'remotar.com.br']);
    expect(suggestion(root, 'Dot Net Core').querySelector('.accept')!.textContent).toContain(
      '.NET',
    );
    expect(suggestion(root, 'remotar.com.br').querySelector('.accept')!.textContent).toContain(
      'Remotar',
    );
  });

  it('accepts the proposal in one click and the list updates', async () => {
    signIn();
    const { api, decisions } = curatingApi();
    const { root, fixture, store } = await render(api);

    suggestion(root, 'Dot Net Core').querySelector<HTMLButtonElement>('.accept')!.click();
    await settle(fixture);
    suggestion(root, 'remotar.com.br').querySelector<HTMLButtonElement>('.accept')!.click();
    await settle(fixture);

    expect(decisions).toEqual([
      { suggestion: 'Dot Net Core', decision: { action: 'map', targetId: 't-dotnet' } },
      { suggestion: 'remotar.com.br', decision: { action: 'approve', name: 'Remotar' } },
    ]);
    expect(root.querySelectorAll('.suggestion').length).toBe(0);
    expect(store.pendingSuggestions()).toBe(0);
    expect(root.querySelector('[role="status"]')!.textContent).toMatch(/recatalog/i);
  });

  it('maps a suggestion to another target of its kind, or ignores it', async () => {
    signIn();
    const { api, decisions } = curatingApi();
    const { root, fixture } = await render(api);

    const channel = suggestion(root, 'remotar.com.br');
    const options = [...channel.querySelectorAll('select option')].map((o) =>
      o.textContent!.trim(),
    );
    expect(options).toContain('LinkedIn');
    expect(options).not.toContain('.NET');
    const select = channel.querySelector('select')!;
    select.value = 'c-linkedin';
    select.dispatchEvent(new Event('change'));
    await settle(fixture);
    channel.querySelector<HTMLButtonElement>('.map-button')!.click();
    await settle(fixture);
    suggestion(root, 'Dot Net Core').querySelector<HTMLButtonElement>('.ignore')!.click();
    await settle(fixture);

    expect(decisions).toEqual([
      { suggestion: 'remotar.com.br', decision: { action: 'map', targetId: 'c-linkedin' } },
      { suggestion: 'Dot Net Core', decision: { action: 'ignore' } },
    ]);
  });

  it("edits a term's coverage and evidence and saves them together", async () => {
    signIn();
    const { api, coverages } = curatingApi();
    const { root, fixture } = await render(api);

    const row = term(root, 'Kafka')!;
    expect(row.querySelector<HTMLButtonElement>('.save')!.disabled).toBe(true);
    const coverage = row.querySelector<HTMLSelectElement>('select.coverage')!;
    coverage.value = 'partial';
    coverage.dispatchEvent(new Event('change'));
    const evidence = row.querySelector<HTMLInputElement>('input')!;
    evidence.value = 'Side project';
    evidence.dispatchEvent(new Event('input'));
    await settle(fixture);
    row.querySelector<HTMLButtonElement>('.save')!.click();
    await settle(fixture);

    expect(coverages).toEqual([['t-kafka', 'partial', 'Side project']]);
  });

  it('merges two terms only after a confirmation', async () => {
    signIn();
    const { api, merges } = curatingApi();
    const { root, fixture } = await render(api);

    const merge = term(root, 'Kafka')!.querySelector<HTMLSelectElement>('select.merge')!;
    merge.value = 't-dotnet';
    merge.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(merges).toEqual([]);
    expect(term(root, 'Kafka')!.querySelector('.confirm')!.textContent).toContain('Kafka');

    term(root, 'Kafka')!.querySelector<HTMLButtonElement>('.confirm-merge')!.click();
    await settle(fixture);

    expect(merges).toEqual([['t-kafka', 't-dotnet']]);
    expect(term(root, 'Kafka')).toBeNull();
  });

  it('says when a name is already taken', async () => {
    signIn();
    const { root, fixture } = await render(
      fakeFunnelApi([], {
        getSuggestions: async () => [unknown],
        decideSuggestion: async () => 'conflict',
      }),
    );

    suggestion(root, 'remotar.com.br').querySelector<HTMLButtonElement>('.accept')!.click();
    await settle(fixture);

    expect(root.querySelector('[role="status"]')!.textContent).toMatch(
      /já é de outro|already belongs/,
    );
  });

  it('shows the demonstration read-only', async () => {
    const { root } = await render(curatingApi().api);

    expect(root.querySelectorAll('.suggestion').length).toBe(2);
    expect(root.querySelectorAll('button, select, input').length).toBe(0);
    expect(term(root, '.NET')!.textContent).toContain('Eight years');
  });

  it('says when the taxonomy could not be read and reads it again on retry', async () => {
    signIn();
    let fail = true;
    const { root, fixture } = await render(
      fakeFunnelApi([], {
        getTerms: async () => {
          if (fail) throw new Error('down');
          return [dotnet];
        },
      }),
    );

    expect(root.querySelector('[role="alert"]')).not.toBeNull();
    fail = false;
    root.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    await settle(fixture);
    expect(term(root, '.NET')).not.toBeNull();
  });
});
