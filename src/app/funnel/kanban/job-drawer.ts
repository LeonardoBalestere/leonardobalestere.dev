import {
  Component,
  ElementRef,
  afterNextRender,
  computed,
  input,
  output,
  viewChild,
} from '@angular/core';
import { Job, STAGES, Stage, reopenTarget } from '../funnel.models';
import { injectFunnelText } from '../funnel.i18n';
import { fitLevel } from './job-card';
import { HistoryState, NotesState } from '../data/funnel-store';

/** Painel lateral com detalhes, histórico e notas da vaga. */
@Component({
  selector: 'app-job-drawer',
  template: `
    <dialog #dialog (close)="closed.emit()" aria-labelledby="job-title">
      <div class="head">
        <span class="mono-kicker">{{ t().job.id(job().id) }}</span>
        <button
          type="button"
          class="close"
          (click)="dialog.close()"
          [attr.aria-label]="t().job.close"
        >
          ✕
        </button>
      </div>

      <div>
        <h2 id="job-title">{{ job().title }}</h2>
        <p class="sub">{{ job().company }} · {{ job().location }}</p>
      </div>

      <div class="controls">
        @if (job().fit !== null) {
          <span class="fit" [class]="fitClass()">fit {{ job().fit }}</span>
        } @else {
          <span class="fit none">{{ t().job.noFit }}</span>
        }
        <select
          class="field"
          [attr.aria-label]="t().job.status"
          [value]="job().stage"
          [disabled]="readOnly() || job().stage === 'discarded'"
          (change)="onStageChange($event)"
        >
          @for (stage of stages; track stage) {
            <option [value]="stage" [selected]="stage === job().stage">
              {{ t().stages[stage] }}
            </option>
          }
        </select>
        @if (job().stage === 'discarded' && !readOnly()) {
          <button
            type="button"
            class="btn btn-primary btn-sm reopen"
            [disabled]="!reopenStage()"
            [title]="t().job.discardedHint"
            (click)="reopen.emit(reopenStage()!)"
          >
            @if (reopenStage(); as stage) {
              {{ t().job.reopen(t().stages[stage]) }}
            } @else {
              {{ t().job.reopenLoading }}
            }
          </button>
        }
        @if (canFollowUp()) {
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            [title]="t().job.followUpHint"
            (click)="followUp.emit()"
          >
            {{ t().job.followUp }}
          </button>
        }
        <a class="btn btn-ghost btn-sm" [href]="job().url" target="_blank" rel="noopener">
          {{ t().job.openPosting }}
        </a>
      </div>

      @if (job().fit !== null && job().fitReason) {
        <div class="reason">
          <span class="mono-kicker">{{ t().job.fitReason }}</span>
          <p>{{ job().fitReason }}</p>
        </div>
      }

      <dl>
        <dt>{{ t().job.channel }}</dt>
        <dd>{{ job().channel }}</dd>
        <dt>{{ t().job.origin }}</dt>
        <dd>{{ t().origins[job().origin] }}</dd>
        <dt>{{ t().job.workMode }}</dt>
        <dd>{{ t().workModes[job().workMode] }}</dd>
        @if (job().level) {
          <dt>{{ t().job.level }}</dt>
          <dd>{{ job().level }}</dd>
        }
        @if (job().international) {
          <dt>{{ t().job.international }}</dt>
          <dd>{{ t().job.yes }}</dd>
        }
        @if (job().salaryText) {
          <dt>{{ t().job.salary }}</dt>
          <dd>{{ job().salaryText }}</dd>
        }
        @if (job().publishedAt; as published) {
          <dt>{{ t().job.publishedAt }}</dt>
          <dd>{{ formatDay(published) }}</dd>
        }
        @if (job().appliedAt; as applied) {
          <dt>{{ t().job.appliedAt }}</dt>
          <dd>{{ formatDay(applied) }}</dd>
        }
        @if (job().lastFollowUpAt; as followedUp) {
          <dt>{{ t().job.lastFollowUp }}</dt>
          <dd>{{ formatDay(followedUp) }}</dd>
        }
        @if (job().followUpDueAt; as dueAt) {
          <dt>{{ job().followUpDue ? t().job.followUpDue : t().job.nextFollowUp }}</dt>
          <dd [class.due]="job().followUpDue">{{ formatDay(dueAt) }}</dd>
        }
        <dt>{{ t().job.terms }}</dt>
        <dd>{{ job().terms.join(', ') || '—' }}</dd>
      </dl>

      <div>
        <span class="mono-kicker">{{ t().job.history }}</span>
        <ol class="timeline" [attr.aria-busy]="history().status === 'loading'">
          <li>
            {{ t().job.entered(t().stages[entryStage()]) }}
            <small>{{ format(job().createdAt) }}</small>
          </li>
          @if (history(); as state) {
            @if (state.status === 'loaded') {
              @for (step of state.transitions; track step.id) {
                <li [class.discarded]="step.to === 'discarded'" [class.voided]="step.voided">
                  {{ t().stages[step.from] }} → {{ t().stages[step.to] }}
                  @if (step.discardReason; as reason) {
                    · {{ t().reasons[reason] }}
                  }
                  @if (step.voided) {
                    <span class="voided-tag">{{ t().job.voided }}</span>
                  }
                  <small>{{ format(step.at) }} · {{ t().job.actors[step.actor] }}</small>
                </li>
              }
            }
          }
        </ol>
        @if (history().status === 'loading') {
          <p class="history-note">{{ t().job.historyLoading }}</p>
        } @else if (history().status === 'failed') {
          <p class="notes-failed" role="alert">
            {{ t().job.historyFailed }}
            <button type="button" class="btn btn-ghost btn-sm" (click)="retryHistory.emit()">
              {{ t().job.notesRetry }}
            </button>
          </p>
        }
      </div>

      <label class="notes">
        <span class="mono-kicker">{{ t().job.notes }}</span>
        @switch (notes().status) {
          @case ('loaded') {
            <textarea
              class="field"
              [readOnly]="readOnly()"
              [placeholder]="t().job.notesPlaceholder"
              [value]="notesText()"
              (blur)="onNotesBlur($event)"
            ></textarea>
          }
          @case ('failed') {
            <textarea class="field" readonly aria-describedby="notes-failed"></textarea>
          }
          @default {
            <textarea class="field" readonly aria-busy="true" [placeholder]="t().job.notesLoading">
            </textarea>
          }
        }
      </label>
      @if (unsaved()) {
        <p class="notes-failed" role="alert">
          {{ t().job.notesUnsaved }}
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            (click)="notesChange.emit(notesText())"
          >
            {{ t().job.notesRetrySave }}
          </button>
        </p>
      }
      @if (notes().status === 'failed') {
        <p class="notes-failed" id="notes-failed" role="alert">
          {{ t().job.notesFailed }}
          <button type="button" class="btn btn-ghost btn-sm" (click)="retryNotes.emit()">
            {{ t().job.notesRetry }}
          </button>
        </p>
      }
    </dialog>
  `,
  styles: `
    dialog {
      position: fixed;
      inset: 0 0 0 auto;
      width: min(440px, 100vw);
      max-width: none;
      height: 100dvh;
      max-height: none;
      margin: 0;
      padding: 26px;
      border: 0;
      border-left: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      overflow: auto;
    }
    dialog[open] {
      display: flex;
      flex-direction: column;
      gap: 18px;
      animation: slide 0.2s ease;
    }
    dialog::backdrop {
      background: rgba(0, 0, 0, 0.5);
    }
    @keyframes slide {
      from {
        transform: translateX(40px);
        opacity: 0;
      }
    }
    .head,
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .close {
      margin-left: auto;
      padding: 4px 10px;
      border: 1px solid var(--ghost-border);
      border-radius: 6px;
      background: none;
      color: var(--text);
      cursor: pointer;
    }
    h2 {
      margin: 0;
      font-family: var(--font-heading);
      font-size: 22px;
      letter-spacing: -0.5px;
    }
    .sub {
      margin: 4px 0 0;
      color: var(--text-muted);
    }
    .fit {
      padding: 5px 10px;
      border-radius: 6px;
      font-family: var(--font-mono);
      font-size: 13px;
      font-weight: 700;
    }
    .none {
      color: var(--text-faint);
      border: 1px dashed var(--border);
      font-weight: 500;
    }
    .high {
      color: var(--green);
      background: color-mix(in srgb, var(--green) 12%, transparent);
    }
    .mid {
      color: var(--amber);
      background: color-mix(in srgb, var(--amber) 12%, transparent);
    }
    .low {
      color: var(--text-faint);
      background: var(--chip-bg);
    }
    .reason {
      padding: 14px 16px;
      border: 1px solid var(--border);
      border-radius: 12px;
      background: var(--surface-2);
      font-size: 13px;
      line-height: 1.6;
    }
    .reason p {
      margin: 4px 0 0;
    }
    dl {
      display: grid;
      grid-template-columns: 110px 1fr;
      gap: 8px 12px;
      margin: 0;
      font-size: 13px;
    }
    dt {
      color: var(--text-faint);
    }
    dd {
      margin: 0;
      font-weight: 600;
    }
    .timeline {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin: 10px 0 0 5px;
      padding: 0 0 0 14px;
      border-left: 1px solid var(--border);
      list-style: none;
      font-size: 13px;
    }
    .timeline li {
      position: relative;
    }
    .timeline li::before {
      content: '';
      position: absolute;
      left: -19px;
      top: 5px;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--purple);
    }
    .timeline .discarded {
      color: var(--red);
    }
    .timeline small {
      display: block;
      font-family: var(--font-mono);
      font-size: 10.5px;
      color: var(--text-faint);
    }
    .timeline .voided {
      text-decoration: line-through;
      color: var(--text-faint);
    }
    .voided-tag {
      margin-left: 6px;
      font-family: var(--font-mono);
      font-size: 10.5px;
      text-decoration: none;
      display: inline-block;
    }
    .history-note {
      margin: 6px 0 0;
      font-size: 12px;
      color: var(--text-faint);
    }
    .notes-failed {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      margin: -8px 0 0;
      font-size: 13px;
      color: var(--red);
    }
    dd.due {
      color: var(--amber);
      font-weight: 600;
    }
    .notes {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
  `,
})
export class JobDrawer {
  readonly job = input.required<Job>();
  readonly notes = input.required<NotesState>();
  readonly history = input.required<HistoryState>();
  readonly retryHistory = output<void>();
  /** Reabrir a Opportunity descartada no Status de antes do descarte. */
  readonly reopen = output<Stage>();
  /** Demonstração: sem mudar o status nem editar as notas. */
  readonly readOnly = input(false);
  readonly closed = output<void>();
  readonly retryNotes = output<void>();
  readonly stageChange = output<Stage>();
  readonly notesChange = output<string>();
  /** O dono cobrou a empresa. */
  readonly followUp = output<void>();

  protected readonly t = injectFunnelText();
  protected readonly stages = STAGES;
  protected readonly notesText = computed(() => {
    const notes = this.notes();
    return notes.status === 'loaded' ? notes.text : '';
  });
  protected readonly unsaved = computed(() => {
    const notes = this.notes();
    return notes.status === 'loaded' && notes.unsaved === true;
  });
  protected readonly fitClass = computed(() => 'fit ' + fitLevel(this.job().fit ?? 0));
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  /** Só Applied e Interview esperam a empresa; nada se registra na demonstração. */
  protected readonly canFollowUp = computed(
    () => !this.readOnly() && (this.job().stage === 'applied' || this.job().stage === 'interview'),
  );

  protected readonly reopenStage = computed(() => {
    const history = this.history();
    return history.status === 'loaded' ? reopenTarget(history.transitions) : null;
  });

  /** Uma vaga adicionada à mão entra em To apply; as demais, em New. */
  protected readonly entryStage = computed<Stage>(() =>
    this.job().origin === 'manual' ? 'toApply' : 'new',
  );

  private readonly dateFormat = computed(
    () =>
      new Intl.DateTimeFormat(this.t().locale, {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }),
  );

  protected format(iso: string): string {
    return this.dateFormat().format(new Date(iso));
  }

  /** Um dia (AAAA-MM-DD ou data e hora), sem hora e sem trocar de dia pelo fuso. */
  protected formatDay(value: string): string {
    const day = value.length === 10 ? new Date(`${value}T12:00:00`) : new Date(value);
    return new Intl.DateTimeFormat(this.t().locale, { dateStyle: 'medium' }).format(day);
  }

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  protected onStageChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const stage = select.value as Stage;
    // Volta o select ao status atual; quem decide a mudança é o kanban
    // (descartar ainda passa pelo diálogo de motivo).
    select.value = this.job().stage;
    if (stage !== this.job().stage) this.stageChange.emit(stage);
  }

  protected onNotesBlur(event: Event): void {
    const notes = (event.target as HTMLTextAreaElement).value;
    if (!this.readOnly() && this.notes().status === 'loaded' && notes !== this.notesText())
      this.notesChange.emit(notes);
  }
}
