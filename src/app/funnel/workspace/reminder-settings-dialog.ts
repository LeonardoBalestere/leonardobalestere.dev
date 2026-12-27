import {
  Component,
  ElementRef,
  afterNextRender,
  inject,
  output,
  signal,
  viewChild,
  OnInit,
} from '@angular/core';
import { FunnelStore } from '../data/funnel-store';
import { REMINDER_PERIOD_DAYS, ReminderSettings } from '../funnel.models';
import { injectFunnelText } from '../funnel.i18n';

type Field = keyof ReminderSettings;

/**
 * Os prazos do dono: Follow-up Period e No-response Period. Também processa os prazos na hora,
 * até a função agendada de lembretes existir. Na demonstração, só leitura.
 */
@Component({
  selector: 'app-reminder-settings-dialog',
  template: `
    <dialog #dialog class="card" (close)="closed.emit()" aria-labelledby="reminders-title">
      <form novalidate (submit)="submit($event)">
        <h3 id="reminders-title">{{ text().title }}</h3>
        <p class="hint">{{ readOnly() ? text().readOnly : text().hint }}</p>

        @if (settings(); as current) {
          @for (field of fields; track field) {
            <label>
              <span>{{ text().fields[field] }}</span>
              <span class="input">
                <input
                  class="field"
                  type="number"
                  inputmode="numeric"
                  [name]="field"
                  [min]="limits.min"
                  [max]="limits.max"
                  step="1"
                  required
                  [value]="current[field]"
                  [disabled]="readOnly()"
                  [attr.aria-invalid]="!!errors()[field]"
                  [attr.aria-describedby]="
                    field + '-help' + (errors()[field] ? ' ' + field + '-error' : '')
                  "
                />
                <span class="unit">{{ text().days }}</span>
              </span>
              <small class="help" [id]="field + '-help'">{{ text().help[field] }}</small>
              @if (errors()[field]; as messages) {
                <small class="error" [id]="field + '-error'">{{ messages.join(' ') }}</small>
              }
            </label>
          }
        } @else if (loadFailed()) {
          <p class="error" role="alert">
            {{ text().loadFailed }}
            <button type="button" class="btn btn-ghost btn-sm" (click)="retry()">
              {{ text().retry }}
            </button>
          </p>
        } @else {
          <p class="hint" aria-busy="true">{{ text().loading }}</p>
        }

        @if (failure()) {
          <p class="error" role="alert">{{ failure() }}</p>
        }
        @if (status()) {
          <p class="status" role="status">{{ status() }}</p>
        }

        @if (!readOnly()) {
          <div class="deadlines">
            <div>
              <b>{{ text().processTitle }}</b>
              <p class="hint">{{ text().processHint }}</p>
            </div>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              [disabled]="busy()"
              (click)="processDeadlines()"
            >
              {{ text().process }}
            </button>
          </div>
        }

        <div class="actions">
          <button type="button" class="btn btn-ghost btn-sm" (click)="dialog.close()">
            {{ readOnly() ? text().close : text().cancel }}
          </button>
          @if (!readOnly()) {
            <button type="submit" class="btn btn-primary btn-sm" [disabled]="busy() || !settings()">
              {{ busy() ? text().saving : text().save }}
            </button>
          }
        </div>
      </form>
    </dialog>
  `,
  styles: `
    dialog {
      width: min(480px, 94vw);
      max-height: 92dvh;
      padding: 26px;
      color: var(--text);
      overflow: auto;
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
    .hint,
    .help {
      margin: 0;
      font-size: 12.5px;
      font-weight: 400;
      color: var(--text-muted);
    }
    label {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--text-muted);
    }
    .input {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .input input {
      width: 96px;
    }
    .unit {
      font-weight: 400;
    }
    .error {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      margin: 0;
      font-size: 12px;
      font-weight: 500;
      color: var(--red);
    }
    .status {
      margin: 0;
      font-size: 13px;
      color: var(--green);
    }
    .deadlines {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px;
      border: 1px solid var(--border);
      border-radius: 10px;
      font-size: 13px;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
  `,
})
export class ReminderSettingsDialog implements OnInit {
  readonly closed = output<void>();

  private readonly store = inject(FunnelStore);
  protected readonly t = injectFunnelText();
  protected readonly text = () => this.t().reminders;
  protected readonly fields: Field[] = ['followUpDays', 'noResponseDays'];
  protected readonly limits = REMINDER_PERIOD_DAYS;
  protected readonly readOnly = this.store.readOnly;
  protected readonly settings = this.store.reminderSettings;

  protected readonly busy = signal(false);
  protected readonly loadFailed = signal(false);
  protected readonly errors = signal<Partial<Record<Field, string[]>>>({});
  protected readonly failure = signal('');
  protected readonly status = signal('');
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  ngOnInit(): void {
    if (!this.settings()) void this.retry();
  }

  protected async retry(): Promise<void> {
    this.loadFailed.set(false);
    this.loadFailed.set(!(await this.store.loadReminderSettings()));
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.readOnly() || this.busy()) return;
    const data = new FormData(event.target as HTMLFormElement);
    const values: Partial<ReminderSettings> = {};
    const errors: Partial<Record<Field, string[]>> = {};
    for (const field of this.fields) {
      const raw = String(data.get(field) ?? '').trim();
      const days = Number(raw);
      if (!raw || !Number.isInteger(days) || days < this.limits.min || days > this.limits.max) {
        errors[field] = [this.text().invalid(this.limits.min, this.limits.max)];
      } else {
        values[field] = days;
      }
    }
    this.status.set('');
    this.failure.set('');
    this.errors.set(errors);
    if (Object.keys(errors).length) return;

    this.busy.set(true);
    const result = await this.store.saveReminderSettings(values as ReminderSettings);
    this.busy.set(false);
    if (result.kind === 'invalid') {
      this.errors.set(result.errors);
    } else if (result.kind === 'failed') {
      this.failure.set(this.text().saveFailed);
    } else {
      this.dialog().nativeElement.close();
    }
  }

  protected async processDeadlines(): Promise<void> {
    this.busy.set(true);
    this.status.set('');
    this.failure.set('');
    const result = await this.store.processDeadlines();
    this.busy.set(false);
    if (result.kind === 'failed') this.failure.set(this.text().processFailed);
    else this.status.set(this.text().processed(result.discarded));
  }
}
