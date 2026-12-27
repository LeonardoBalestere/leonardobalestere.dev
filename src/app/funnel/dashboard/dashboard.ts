import { Component, computed, inject } from '@angular/core';
import { DecimalPipe, PercentPipe } from '@angular/common';
import { FunnelStore } from '../data/funnel-store';
import { injectFunnelText } from '../funnel.i18n';
import { StageConversionChart } from './stage-conversion-chart';
import { ChannelResponseChart } from './channel-response-chart';
import { FitComparison } from './fit-comparison';
import { DailyNewChart } from './daily-new-chart';
import { CvCoverage } from './cv-coverage';

@Component({
  selector: 'app-dashboard',
  imports: [
    DecimalPipe,
    PercentPipe,
    StageConversionChart,
    ChannelResponseChart,
    FitComparison,
    DailyNewChart,
    CvCoverage,
  ],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class Dashboard {
  protected readonly store = inject(FunnelStore);
  protected readonly t = injectFunnelText();

  /** Os números do Dashboard, quando chegaram; os já lidos ficam enquanto a nova leitura não chega. */
  protected readonly metrics = computed(() => {
    const state = this.store.metrics();
    return state.status === 'loaded' ? state.metrics : null;
  });

  constructor() {
    void this.store.loadMetrics();
  }

  /** Por que os números não chegaram, como o quadro diz. */
  protected readonly metricsError = computed(() => {
    const state = this.store.metrics();
    if (state.status !== 'failed') return '';
    return state.error === 'rateLimited'
      ? this.t().workspace.rateLimited
      : this.t().dashboard.loadFailed;
  });

  protected time(at: string): string {
    return new Intl.DateTimeFormat(this.t().locale, { hour: '2-digit', minute: '2-digit' }).format(
      new Date(at),
    );
  }

  protected readonly activeJobs = computed(
    () => this.store.jobs().filter((job) => job.stage !== 'discarded').length,
  );

  protected readonly newToday = computed(() => {
    const today = new Date().toDateString();
    return this.store.jobs().filter((job) => new Date(job.history[0].at).toDateString() === today)
      .length;
  });

  protected readonly interviews = computed(() =>
    this.store.jobs().filter((job) => job.stage === 'interview'),
  );

  protected readonly nextInterview = computed(() => {
    const dates = this.interviews()
      .map((job) => job.nextInterview?.at)
      .filter((at): at is string => !!at)
      .sort();
    if (!dates.length) return null;
    return new Intl.DateTimeFormat(this.t().locale, {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
    }).format(new Date(dates[0]));
  });
}
