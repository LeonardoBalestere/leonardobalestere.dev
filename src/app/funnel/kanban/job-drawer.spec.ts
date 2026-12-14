import { TestBed } from '@angular/core/testing';
import { JobDrawer } from './job-drawer';
import { HistoryState, NotesState } from '../data/funnel-store';
import { aJob } from '../data/funnel-testing';

describe('JobDrawer notes', () => {
  beforeAll(() => {
    // jsdom não implementa showModal.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
  });

  function render(
    notes: NotesState,
    readOnly = false,
    history: HistoryState = { status: 'loaded', transitions: [] },
    job = aJob(),
  ) {
    const fixture = TestBed.createComponent(JobDrawer);
    fixture.componentRef.setInput('history', history);
    fixture.componentRef.setInput('readOnly', readOnly);
    fixture.componentRef.setInput('job', job);
    fixture.componentRef.setInput('notes', notes);
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  it('keeps the notes read-only while they load', () => {
    const { root } = render({ status: 'loading' });
    expect(root.querySelector('textarea')!.readOnly).toBe(true);
  });

  it('shows the error and a retry when the read fails, and the notes stay read-only', () => {
    const { fixture, root } = render({ status: 'failed' });
    const retried = vi.fn();
    fixture.componentInstance.retryNotes.subscribe(retried);

    expect(root.querySelector('textarea')!.readOnly).toBe(true);
    expect(root.querySelector('[role=alert]')!.textContent).toContain('Não foi possível ler');
    (root.querySelector('[role=alert] button') as HTMLButtonElement).click();
    expect(retried).toHaveBeenCalled();
  });

  it('lets the owner edit notes that were read', () => {
    const { fixture, root } = render({ status: 'loaded', text: 'oi' });
    const changed = vi.fn();
    fixture.componentInstance.notesChange.subscribe(changed);
    const textarea = root.querySelector('textarea')!;

    expect(textarea.readOnly).toBe(false);
    expect(textarea.value).toBe('oi');
    textarea.value = 'novo';
    textarea.dispatchEvent(new Event('blur'));
    expect(changed).toHaveBeenCalledWith('novo');
  });

  it('marks notes the API refused as unsaved and offers to save them again', () => {
    const { fixture, root } = render({ status: 'loaded', text: 'digitado', unsaved: true });
    const changed = vi.fn();
    fixture.componentInstance.notesChange.subscribe(changed);

    expect(root.querySelector('textarea')!.value).toBe('digitado');
    expect(root.querySelector('[role=alert]')!.textContent).toContain('Notas não salvas');
    (root.querySelector('[role=alert] button') as HTMLButtonElement).click();
    expect(changed).toHaveBeenCalledWith('digitado');
  });

  it('keeps a read-only demonstration from changing the Status or the notes', () => {
    const { root } = render({ status: 'loaded', text: 'oi' }, true);

    expect(root.querySelector('select')!.disabled).toBe(true);
    expect(root.querySelector('textarea')!.readOnly).toBe(true);
  });

  const steps = (root: HTMLElement) =>
    [...root.querySelectorAll('.timeline li')].map((li) =>
      li.textContent!.replace(/\s+/g, ' ').trim(),
    );

  it('starts the history at the entry, To apply for a manual Opportunity, then the Transitions', () => {
    const { root } = render(
      { status: 'loading' },
      false,
      {
        status: 'loaded',
        transitions: [
          {
            id: 't1',
            from: 'toApply',
            to: 'applied',
            at: '2026-12-02T10:00:00Z',
            actor: 'owner',
            voided: true,
          },
          {
            id: 't2',
            from: 'applied',
            to: 'discarded',
            at: '2026-12-03T10:00:00Z',
            actor: 'system',
            discardReason: 'duplicate',
            voided: false,
          },
        ],
      },
      aJob({ origin: 'manual' }),
    );

    const [entry, first, second] = steps(root);
    expect(entry).toContain('Entrou no funil em Vou aplicar');
    expect(first).toContain('Vou aplicar → Aplicada');
    expect(first).toContain('anulada por correção');
    expect(first).toContain('você');
    expect(root.querySelectorAll('.timeline li')[1].classList).toContain('voided');
    expect(second).toContain('Aplicada → Descartada · Duplicada');
    expect(second).toContain('sistema');
  });

  it('starts an automated Opportunity in New', () => {
    const { root } = render(
      { status: 'loading' },
      false,
      undefined,
      aJob({ origin: 'automatedSearch' }),
    );
    expect(steps(root)[0]).toContain('Entrou no funil em Nova');
  });

  it('shows an error with a retry, not an empty history, when the read fails', () => {
    const { fixture, root } = render({ status: 'loading' }, false, { status: 'failed' });
    const retried = vi.fn();
    fixture.componentInstance.retryHistory.subscribe(retried);

    const alert = root.querySelector('[role=alert]')!;
    expect(alert.textContent).toContain('Não foi possível ler o histórico');
    (alert.querySelector('button') as HTMLButtonElement).click();
    expect(retried).toHaveBeenCalled();
  });

  const details = (root: HTMLElement) =>
    Object.fromEntries(
      [...root.querySelectorAll('dt')].map((dt) => [
        dt.textContent!.trim(),
        dt.nextElementSibling!.textContent!.trim(),
      ]),
    );

  it('shows the Posting Snapshot fields that are present and the terms as one list', () => {
    const { root } = render({ status: 'loading' }, false, undefined, {
      ...aJob({ terms: ['C#', 'SQL'] }),
      workMode: 'onSite',
      level: 'Sênior',
      international: true,
      salaryText: 'R$ 15 mil',
      publishedAt: '2026-11-30',
      appliedAt: '2026-12-02T10:00:00Z',
    });

    expect(details(root)).toMatchObject({
      'Modo de trabalho': 'Presencial',
      Nível: 'Sênior',
      Internacional: 'Sim',
      Salário: 'R$ 15 mil',
      Termos: 'C#, SQL',
    });
    expect(details(root)['Publicada em']).toContain('2026');
    expect(details(root)['Aplicada em']).toContain('2026');
    expect(root.textContent).not.toContain('Obrigatórios');
  });

  it('leaves out absent fields', () => {
    const { root } = render({ status: 'loading' });
    expect(Object.keys(details(root))).not.toContain('Salário');
    expect(Object.keys(details(root))).not.toContain('Internacional');
  });

  it('says "no fit assessment" for an Opportunity without a fit score, never 0', () => {
    const { root } = render({ status: 'loading' }, false, undefined, aJob({ fit: null }));
    expect(root.querySelector('.fit')!.textContent!.trim()).toBe('sem avaliação de fit');
  });

  it('offers to reopen a discarded Opportunity in the Status it had before, and nothing else', () => {
    const { fixture, root } = render(
      { status: 'loading' },
      false,
      {
        status: 'loaded',
        transitions: [
          {
            id: 't1',
            from: 'interview',
            to: 'discarded',
            at: '2026-12-03T10:00:00Z',
            actor: 'owner',
            discardReason: 'companyRejected',
            voided: false,
          },
        ],
      },
      aJob({ stage: 'discarded', discardReason: 'companyRejected' }),
    );
    const reopened = vi.fn();
    fixture.componentInstance.reopen.subscribe(reopened);
    const button = root.querySelector('button.reopen') as HTMLButtonElement;

    expect(button.textContent!.trim()).toBe('Reabrir em Entrevista');
    expect(root.querySelector('select')!.disabled).toBe(true);
    button.click();
    expect(reopened).toHaveBeenCalledWith('interview');
  });
});
