export const STAGES = [
  'new',
  'toApply',
  'applied',
  'interview',
  'offer',
  'accepted',
  'discarded',
] as const;
export type Stage = (typeof STAGES)[number];

/**
 * Voltar a um Status anterior do funil é uma Correction, que anula as Transitions que desfaz.
 * Discarded fica fora da ordem do funil.
 */
export function isCorrection(from: Stage, to: Stage): boolean {
  if (from === 'discarded' || to === 'discarded') return false;
  return STAGES.indexOf(to) < STAGES.indexOf(from);
}

/** O Status de antes do descarte, lido do histórico: o único para onde a Opportunity reabre. */
export function reopenTarget(transitions: readonly Transition[]): Stage | null {
  const discards = transitions.filter((step) => step.to === 'discarded' && !step.voided);
  return discards.at(-1)?.from ?? null;
}

export const DISCARD_REASONS = [
  'notInterested',
  'companyRejected',
  'noResponse',
  'positionClosed',
  'declinedOffer',
  'duplicate',
] as const;
export type DiscardReason = (typeof DISCARD_REASONS)[number];

/** Como a vaga entrou no funil. */
export type Origin = 'automatedSearch' | 'emailAlert' | 'manual';

export const WORK_MODES = ['remote', 'hybrid', 'onSite'] as const;
export type WorkMode = (typeof WORK_MODES)[number];

/** O que a lista pede à API: modos de trabalho (vazio = todos), busca e ordem. */
export interface ListQuery {
  workModes: WorkMode[];
  search: string;
  /** `recent`: entrada no funil, mais nova primeiro; `fit`: maior fit primeiro, sem fit por último. */
  sort: 'recent' | 'fit';
}

/** Uma vaga adicionada à mão; só título, empresa, link e modo de trabalho são obrigatórios. */
export interface NewPosting {
  title: string;
  company: string;
  url: string;
  workMode: WorkMode;
  location?: string;
  level?: string;
  international?: boolean;
  salaryText?: string;
  channel?: string;
  /** AAAA-MM-DD */
  publishedAt?: string;
  terms?: string[];
}

/** Os erros por campo que a API devolveu a um registro. */
export type RegistrationErrors = Partial<Record<keyof NewPosting, string[]>>;

/** O que o Catálogo respondeu ao registro: o id da vaga (nova ou que já tinha) ou os erros. */
export type CatalogRegistration =
  | { kind: 'created'; postingId: string }
  | { kind: 'existing'; postingId: string }
  | { kind: 'invalid'; errors: RegistrationErrors };

/**
 * Como terminou o registro de uma vaga à mão: a Opportunity nova, a que já existia, os erros por
 * campo, ou `pending` quando o Catálogo aceitou a vaga e o funil ainda não a mostra.
 */
export type Registration =
  | { kind: 'created'; id: string }
  | { kind: 'existing'; id: string }
  | { kind: 'invalid'; errors: RegistrationErrors }
  | { kind: 'pending' };

/** Uma vaga de um par de possíveis duplicatas, com o que basta para distinguir as duas. */
export interface DuplicatePosting {
  postingId: string;
  title: string;
  company: string;
  url: string;
  location: string;
  workMode: WorkMode;
  level: string;
  channel: string;
  origin: Origin;
  /** AAAA-MM-DD */
  publishedAt?: string;
  /** ISO 8601; quando o Catálogo recebeu a vaga. */
  catalogedAt: string;
}

/**
 * Um Duplicate Candidate pendente do Catálogo: a vaga que ele já tinha e a nova, com empresa e
 * título equivalentes sob outro link. Juntar mantém a que já existia; a nova vira um alias.
 */
export interface DuplicateCandidate {
  id: string;
  /** ISO 8601 */
  detectedAt: string;
  existing: DuplicatePosting;
  new: DuplicatePosting;
}

/** Como o dono decide um par: a mesma vaga (juntar) ou vagas diferentes. */
export type DuplicateDecision = 'merge' | 'distinct';

/** Se uma Mapping Suggestion é sobre a grafia de um termo ou sobre um canal. */
export type SuggestionKind = 'term' | 'channel';

/**
 * Uma grafia ou um canal que o Catálogo ainda não conhece, com quantas vagas o trazem e a proposta
 * da busca: um alvo que já existe ou um nome novo.
 */
export interface MappingSuggestion {
  kind: SuggestionKind;
  rawValue: string;
  occurrences: number;
  suggestedTarget?: { id: string; name: string };
  suggestedNewName?: string;
}

/** Como o dono decide uma sugestão: criar (com o nome dado), juntar a um alvo ou ignorar. */
export type SuggestionDecision =
  { action: 'approve'; name: string } | { action: 'map'; targetId: string } | { action: 'ignore' };

/** Um termo da taxonomia, como o dono o cura. */
export interface CuratedTerm {
  id: string;
  name: string;
  category: string;
  spellings: string[];
  coverage: CoverageLevel;
  evidence: string;
  postings: number;
}

/** Um canal da taxonomia, com os nomes que já significam ele. */
export interface CuratedChannel {
  id: string;
  name: string;
  aliases: string[];
}

/** O que o Catálogo respondeu a uma decisão de curadoria. */
export type CurationOutcome = 'done' | 'conflict' | 'notFound' | 'invalid';

/** Os prazos do dono, em dias (Reminder Settings no Funnel). */
export interface ReminderSettings {
  /** Follow-up Period: dias sem notícia até uma vaga em Applied ou Interview pedir follow-up. */
  followUpDays: number;
  /** No-response Period: dias em Applied sem nenhuma Transition até o Funnel descartar a vaga. */
  noResponseDays: number;
}

/** Os limites que a API aceita para cada prazo. */
export const REMINDER_PERIOD_DAYS = { min: 1, max: 365 } as const;

/** O que a API respondeu ao salvar os prazos: os salvos ou os erros por campo. */
export type ReminderSettingsSave =
  | { kind: 'saved'; settings: ReminderSettings }
  | { kind: 'invalid'; errors: Partial<Record<keyof ReminderSettings, string[]>> };

export type InterviewKind = 'technical' | 'culture' | 'hr';

export const COVERAGE_LEVELS = ['has', 'partial', 'toConfirm', 'gap'] as const;
export type CoverageLevel = (typeof COVERAGE_LEVELS)[number];

export interface StageTransition {
  stage: Stage;
  /** ISO 8601 */
  at: string;
}

/** Uma Transition como a API a guarda: de onde, para onde, quando, por quem e se foi anulada. */
export interface Transition {
  id: string;
  from: Stage;
  to: Stage;
  /** ISO 8601 */
  at: string;
  actor: 'owner' | 'system';
  discardReason?: DiscardReason;
  /** Uma Correction posterior desfez esta Transition. */
  voided: boolean;
}

export interface Job {
  id: string;
  /** O id da vaga no Catálogo, derivado do link; o mesmo para a vaga e a sua Opportunity. */
  postingId: string;
  title: string;
  company: string;
  location: string;
  url: string;
  /** Nota de 0 a 100 dada pela rotina do Claude; nula sem avaliação (vaga adicionada à mão). */
  fit: number | null;
  fitReason: string;
  /** Onde a vaga foi encontrada (LinkedIn, Gupy, indicação...). */
  channel: string;
  origin: Origin;
  /** Nomes canônicos dos termos da vaga, sem classificação. */
  terms: string[];
  workMode: WorkMode;
  level: string;
  international: boolean;
  salaryText: string;
  /** AAAA-MM-DD */
  publishedAt?: string;
  stage: Stage;
  /** ISO 8601; quando a Opportunity entrou no funil. */
  createdAt: string;
  /** Transições em ordem cronológica; a última é o status atual. */
  history: StageTransition[];
  discardReason?: DiscardReason;
  /** ISO 8601; quando a vaga foi aplicada, se foi. */
  appliedAt?: string;
  /**
   * Pede um Follow-up agora, pela regra do Funnel (regra 6): em Applied ou Interview, passado o
   * Follow-up Period desde a entrada no Status ou o último Follow-up. A tela não refaz a conta.
   */
  followUpDue: boolean;
  /** ISO 8601; quando pede (ou passou a pedir) um Follow-up; ausente fora de Applied e Interview. */
  followUpDueAt?: string;
  /** ISO 8601; o último Follow-up que o dono registrou. */
  lastFollowUpAt?: string;
  nextInterview?: { kind: InterviewKind; at: string };
}

export interface StageConversion {
  stage: Exclude<Stage, 'discarded'>;
  reached: number;
  /** Média de dias na etapa, das que saíram dela; ausente na última ou se nenhuma saiu. */
  avgDays?: number;
  /** De 0 a 1, das que alcançaram a etapa, quantas alcançaram a seguinte; ausente na última. */
  toNext?: number;
}

export interface ChannelResponse {
  channel: string;
  /** 0 a 1 */
  rate: number;
  applied: number;
  responses: number;
}

export interface DailyNewJobs {
  /** AAAA-MM-DD */
  date: string;
  automatedSearch: number;
  emailAlert: number;
  manual: number;
}

export interface TermCoverage {
  term: string;
  level: CoverageLevel;
  /** Quantas vagas pedem o termo. */
  postings?: number;
}

/** Os seis números do painel, calculados pelo serviço Dashboard sobre o período pedido. */
export interface DashboardMetrics {
  computedAt: string;
  periodDays: number;
  /** Aplicações no período e no período anterior, de mesmo tamanho. */
  applications: number;
  previousApplications: number;
  /** Só contam para a taxa de resposta as aplicadas há mais do que isso. */
  responseWindowDays: number;
  /** De 0 a 1; nula se nenhuma aplicação passou da janela. */
  responseRate: number | null;
  conversion: StageConversion[];
  responseByChannel: ChannelResponse[];
  /** Média da nota de fit; nula se nenhuma vaga do grupo tem nota. */
  fit: { advanced: number | null; discarded: number | null };
  newPerDay: DailyNewJobs[];
  coverage: TermCoverage[];
}

/** O cabeçalho da área de trabalho: a última rodada da busca e o próximo e-mail (de exemplo). */
export interface DashboardSummary {
  updatedAt: string;
  lastRun: { at: string; newJobs: number };
  reminders: { returnDays: number; nextEmailAt: string };
}
