import { TestBed } from '@angular/core/testing';
import { JobDrawer } from './job-drawer';
import { NotesState } from '../data/funnel-store';
import { aJob } from '../data/funnel-testing';

describe('JobDrawer notes', () => {
  beforeAll(() => {
    // jsdom não implementa showModal.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
  });

  function render(notes: NotesState, readOnly = false) {
    const fixture = TestBed.createComponent(JobDrawer);
    fixture.componentRef.setInput('readOnly', readOnly);
    fixture.componentRef.setInput('job', aJob());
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
});
