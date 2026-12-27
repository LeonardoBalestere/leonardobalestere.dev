import { FunnelApi } from './funnel-api';
import { createSampleSummary } from './sample-data';
import { Job } from '../funnel.models';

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
    getReminderSettings: async () => ({ followUpDays: 7, noResponseDays: 30 }),
    saveReminderSettings: async (settings) => ({ kind: 'saved', settings }),
    processDeadlines: async () => [],
    ...overrides,
  };
}
