import { Component, ElementRef, afterNextRender, input, output, viewChild } from '@angular/core';
import { Job, Stage } from '../funnel.models';
import { injectFunnelText } from '../funnel.i18n';

/** Confirma a volta a um Status anterior: uma Correction anula as Transitions que desfaz. */
@Component({
  selector: 'app-correction-dialog',
  template: `
    <dialog #dialog class="card" (close)="onClose()" aria-labelledby="correction-title">
      <form method="dialog" (submit)="confirm()">
        <h3 id="correction-title">{{ t().correction.title }}</h3>
        <p>{{ job().title }} · {{ job().company }}</p>
        <p>
          {{ t().correction.text(t().stages[job().stage], t().stages[stage()]) }}
        </p>
        <div class="actions">
          <button type="button" class="btn btn-ghost btn-sm" (click)="dialog.close()">
            {{ t().correction.cancel }}
          </button>
          <button type="submit" class="btn btn-primary btn-sm">
            {{ t().correction.confirm }}
          </button>
        </div>
      </form>
    </dialog>
  `,
  styles: `
    dialog {
      width: min(420px, 92vw);
      padding: 26px;
      color: var(--text);
    }
    dialog::backdrop {
      background: rgba(0, 0, 0, 0.5);
    }
    form {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    h3 {
      margin: 0;
      font-family: var(--font-heading);
      font-size: 19px;
    }
    p {
      margin: 0;
      font-size: 13px;
      line-height: 1.6;
      color: var(--text-muted);
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
  `,
})
export class CorrectionDialog {
  readonly job = input.required<Job>();
  readonly stage = input.required<Stage>();
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();

  protected readonly t = injectFunnelText();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private done = false;

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  protected confirm(): void {
    this.done = true;
    this.confirmed.emit();
  }

  protected onClose(): void {
    if (!this.done) this.cancelled.emit();
  }
}
