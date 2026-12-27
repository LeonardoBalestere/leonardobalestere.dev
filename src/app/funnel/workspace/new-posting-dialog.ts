import {
  Component,
  ElementRef,
  afterNextRender,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FunnelStore } from '../data/funnel-store';
import { NewPosting, Registration, WORK_MODES, WorkMode } from '../funnel.models';
import { injectFunnelText } from '../funnel.i18n';

type Field = keyof NewPosting;

/** Os limites da API (PostingSnapshot no job-funnel), para o navegador avisar antes. */
const MAX_LENGTH = {
  title: 300,
  company: 200,
  url: 2048,
  location: 200,
  level: 100,
  salaryText: 200,
  channel: 100,
} as const;

/** Formulário do dono para adicionar uma vaga à mão. */
@Component({
  selector: 'app-new-posting-dialog',
  template: `
    <dialog #dialog class="card" (close)="closed.emit()" aria-labelledby="new-posting-title">
      <form novalidate (submit)="submit($event)">
        <h3 id="new-posting-title">{{ text().title }}</h3>
        <p class="hint">{{ text().hint }}</p>

        @for (field of textFields; track field.name) {
          <label>
            <span>{{ text().fields[field.name] }}{{ field.required ? ' *' : '' }}</span>
            <input
              class="field"
              [name]="field.name"
              [type]="field.type"
              [required]="field.required"
              [attr.maxlength]="field.max"
              [attr.aria-invalid]="!!errors()[field.name]"
              [attr.aria-describedby]="errors()[field.name] ? field.name + '-error' : null"
            />
            @if (errors()[field.name]; as messages) {
              <small class="error" [id]="field.name + '-error'">{{ messages.join(' ') }}</small>
            }
          </label>
          @if (field.name === 'url') {
            <label>
              <span>{{ text().fields.workMode }} *</span>
              <select
                class="field"
                name="workMode"
                required
                [attr.aria-invalid]="!!errors().workMode"
                [attr.aria-describedby]="errors().workMode ? 'workMode-error' : null"
              >
                <option value="">—</option>
                @for (mode of workModes; track mode) {
                  <option [value]="mode">{{ t().workModes[mode] }}</option>
                }
              </select>
              @if (errors().workMode; as messages) {
                <small class="error" id="workMode-error">{{ messages.join(' ') }}</small>
              }
            </label>
          }
        }

        <label class="check">
          <input type="checkbox" name="international" />
          {{ text().fields.international }}
        </label>

        @if (failure()) {
          <p class="error" role="alert">{{ failure() }}</p>
        }

        <div class="actions">
          <button type="button" class="btn btn-ghost btn-sm" (click)="dialog.close()">
            {{ text().cancel }}
          </button>
          <button type="submit" class="btn btn-primary btn-sm" [disabled]="busy()">
            {{ busy() ? text().saving : text().submit }}
          </button>
        </div>
      </form>
    </dialog>
  `,
  styles: `
    dialog {
      width: min(520px, 94vw);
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
      gap: 12px;
    }
    h3 {
      margin: 0;
      font-family: var(--font-heading);
      font-size: 19px;
    }
    .hint {
      margin: 0;
      font-size: 13px;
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
    label.check {
      flex-direction: row;
      align-items: center;
      gap: 10px;
    }
    .error {
      margin: 0;
      font-size: 12px;
      font-weight: 500;
      color: var(--red);
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
  `,
})
export class NewPostingDialog {
  /** A Opportunity que ficou no funil e se ela já existia. */
  /** A Opportunity que ficou no funil; `id` nulo quando o funil ainda não a mostra. */
  readonly registered = output<{ id: string | null; existing: boolean }>();
  readonly closed = output<void>();

  private readonly store = inject(FunnelStore);
  protected readonly t = injectFunnelText();
  protected readonly text = () => this.t().newPosting;
  protected readonly workModes = WORK_MODES;
  protected readonly textFields: {
    name: Exclude<Field, 'workMode' | 'international'>;
    type: string;
    required: boolean;
    max?: number;
  }[] = [
    { name: 'title', type: 'text', required: true, max: MAX_LENGTH.title },
    { name: 'company', type: 'text', required: true, max: MAX_LENGTH.company },
    { name: 'url', type: 'url', required: true, max: MAX_LENGTH.url },
    { name: 'location', type: 'text', required: false, max: MAX_LENGTH.location },
    { name: 'level', type: 'text', required: false, max: MAX_LENGTH.level },
    { name: 'salaryText', type: 'text', required: false, max: MAX_LENGTH.salaryText },
    { name: 'channel', type: 'text', required: false, max: MAX_LENGTH.channel },
    { name: 'publishedAt', type: 'date', required: false },
    { name: 'terms', type: 'text', required: false },
  ];

  protected readonly busy = signal(false);
  protected readonly errors = signal<Partial<Record<Field, string[]>>>({});
  protected readonly failure = signal('');
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const value = (name: Field) => String(data.get(name) ?? '').trim();
    const missing = (['title', 'company', 'url', 'workMode'] as const).filter((f) => !value(f));
    if (missing.length) {
      this.errors.set(Object.fromEntries(missing.map((f) => [f, [this.text().required]])));
      return;
    }
    const posting: NewPosting = {
      title: value('title'),
      company: value('company'),
      url: value('url'),
      workMode: value('workMode') as WorkMode,
      location: value('location'),
      level: value('level'),
      international: data.get('international') === 'on',
      salaryText: value('salaryText'),
      channel: value('channel'),
      publishedAt: value('publishedAt'),
      terms: value('terms')
        .split(',')
        .map((term) => term.trim())
        .filter(Boolean),
    };
    this.busy.set(true);
    this.errors.set({});
    this.failure.set('');
    let result: Registration;
    try {
      result = await this.store.register(posting);
    } catch {
      this.failure.set(this.text().failed);
      this.busy.set(false);
      return;
    }
    this.busy.set(false);
    if (result.kind === 'invalid') {
      this.errors.set(result.errors);
      return;
    }
    this.registered.emit(
      result.kind === 'pending'
        ? { id: null, existing: false }
        : { id: result.id, existing: result.kind === 'existing' },
    );
    this.dialog().nativeElement.close();
  }
}
