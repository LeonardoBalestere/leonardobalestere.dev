import { FunnelLive, LiveHandlers } from './funnel-live';
import { FunnelApi } from './funnel-api';
import { createSampleSummary } from './sample-data';
import { DashboardMetrics, Job } from '../funnel.models';

/** Uma Opportunity para testes; `daysAgo` data a última transição. */
export function aJob(overrides: Partial<Job> & { daysAgo?: number } = {}): Job {
  const { daysAgo = 1, ...rest } = overrides;
  const at = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString();
  const stage = rest.stage ?? 'new';
  return {
    id: '1',
    postingId: 'p1',
    title: 'Backend .NET',
    company: 'Acme',
    location: 'Remoto',
    url: 'https://example.com/job',
    fit: 80,
    fitReason: '',
    channel: 'LinkedIn',
    origin: 'manual',
    terms: ['C#'],
    workMode: 'remote',
    level: '',
    international: false,
    salaryText: '',
    stage,
    createdAt: at,
    history: [{ stage, at }],
    followUpDue: false,
    ...rest,
  };
}

/** Os números do painel para testes, como o Dashboard os responde já traduzidos. */
export function someMetrics(overrides: Partial<DashboardMetrics> = {}): DashboardMetrics {
  return {
    computedAt: '2026-12-27T08:00:00Z',
    periodDays: 30,
    applications: 12,
    previousApplications: 9,
    responseWindowDays: 14,
    responseRate: 0.25,
    conversion: [
      { stage: 'new', reached: 40, avgDays: 1.5 },
      { stage: 'toApply', reached: 20, avgDays: 2 },
      { stage: 'applied', reached: 12, avgDays: 8 },
      { stage: 'interview', reached: 3, avgDays: 5 },
      { stage: 'offer', reached: 1 },
      { stage: 'accepted', reached: 0 },
    ],
    responseByChannel: [{ channel: 'LinkedIn', rate: 0.25, applied: 8, responses: 2 }],
    fit: { advanced: 84, discarded: 61 },
    newPerDay: [{ date: '2026-12-26', automatedSearch: 5, emailAlert: 1, manual: 0 }],
    coverage: [{ term: '.NET', level: 'has', postings: 30 }],
    ...overrides,
  };
}

/** Uma FunnelApi em memória, que aceita tudo; sobrescreva o que o teste precisa. */
export function fakeFunnelApi(
  jobs: Job[] = [aJob()],
  overrides: Partial<FunnelApi> = {},
): FunnelApi {
  return {
    getJobs: async () => jobs.map((job) => ({ ...job })),
    getNotes: async () => '',
    getTransitions: async () => [],
    getSummary: async () => createSampleSummary(),
    getDashboard: async () => someMetrics(),
    moveJob: async (_id, stage, discardReason) => ({ stage, discardReason }),
    saveNotes: async () => undefined,
    recordFollowUp: async () => ({
      lastFollowUpAt: new Date().toISOString(),
      followUpDueAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    }),
    registerPosting: async () => ({ kind: 'created', postingId: 'p-new' }),
    findByPosting: async (postingId) => jobs.find((job) => job.postingId === postingId) ?? null,
    getDuplicates: async () => [],
    decideDuplicate: async (_id, decision) =>
      decision === 'merge' ? { kind: 'merged', aliasPostingId: 'p-alias' } : { kind: 'distinct' },
    getSuggestions: async () => [],
    decideSuggestion: async () => 'done',
    getTerms: async () => [],
    getChannels: async () => [],
    setCoverage: async () => 'done',
    mergeTerms: async () => 'done',
    getReminderSettings: async () => ({ followUpDays: 7, noResponseDays: 30 }),
    saveReminderSettings: async (settings) => ({ kind: 'saved', settings }),
    processDeadlines: async () => [],
    ...overrides,
  };
}

/** Um hub falso: o teste manda mensagens e derruba ou religa a conexão. */
export function fakeLive() {
  let handlers: LiveHandlers | null = null;
  let closed = false;
  const live: FunnelLive = {
    connect: (given) => {
      handlers = given;
      return () => {
        closed = true;
      };
    },
  };
  return {
    live,
    get connected() {
      return handlers !== null && !closed;
    },
    created: (opportunityId: string, postingId = 'p-' + opportunityId) =>
      handlers?.created({ opportunityId, postingId }),
    reconnected: () => handlers?.reconnected(),
  };
}
