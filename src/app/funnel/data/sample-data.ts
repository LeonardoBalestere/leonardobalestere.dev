import { DashboardSummary } from '../funnel.models';

/**
 * Números de exemplo do painel e do cabeçalho, até o serviço Painel existir; a tela os marca como
 * exemplo. As Opportunities vêm sempre da API (a demonstração é o Tenant de demonstração).
 */

function daysAgo(days: number, hour = 9, minute = 0): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

export function createSampleSummary(): DashboardSummary {
  const perDay = [6, 9, 4, 11, 7, 3, 2, 8, 12, 5, 9, 6, 4, 9];
  const nextMonday = new Date();
  nextMonday.setDate(nextMonday.getDate() + ((8 - nextMonday.getDay()) % 7 || 7));
  nextMonday.setHours(8, 0, 0, 0);

  return {
    updatedAt: daysAgo(0, new Date().getHours(), Math.max(new Date().getMinutes() - 2, 0)),
    lastRun: { at: daysAgo(0, 7, 41), newJobs: 9, pendingTerms: 2 },
    applications30d: 31,
    applicationsDelta: 6,
    responseRate: 0.23,
    conversion: [
      { stage: 'new', reached: 128, avgDays: 1.2 },
      { stage: 'toApply', reached: 46, avgDays: 2.8 },
      { stage: 'applied', reached: 31, avgDays: 9.4 },
      { stage: 'interview', reached: 7, avgDays: 6.1 },
      { stage: 'offer', reached: 1 },
    ],
    responseByChannel: [
      { channel: 'Indicação', rate: 0.67, applied: 3 },
      { channel: 'Recrutador', rate: 0.5, applied: 4 },
      { channel: 'LinkedIn', rate: 0.25, applied: 12 },
      { channel: 'Gupy', rate: 0.18, applied: 11 },
      { channel: 'Himalayas', rate: 0.11, applied: 9 },
      { channel: 'InfoJobs', rate: 0, applied: 4 },
    ],
    fit: { advanced: 84, discarded: 63 },
    newPerDay: perDay.map((total, i) => {
      const emailAlert = Math.round(total * 0.25);
      const manual = i % 4 === 0 ? 1 : 0;
      return {
        date: daysAgo(perDay.length - 1 - i).slice(0, 10),
        automatedSearch: total - emailAlert - manual,
        emailAlert,
        manual,
      };
    }),
    coverage: [
      { term: '.NET moderno', level: 'partial' },
      { term: 'CI/CD', level: 'has' },
      { term: 'SQL Server', level: 'has' },
      { term: 'Azure', level: 'partial' },
      { term: 'Mensageria', level: 'partial' },
      { term: 'Agile', level: 'toConfirm' },
      { term: 'Code review', level: 'toConfirm' },
      { term: 'Docker', level: 'gap' },
      { term: 'AWS', level: 'partial' },
      { term: 'React', level: 'partial' },
      { term: 'Testes automatizados', level: 'has' },
      { term: 'Inglês', level: 'toConfirm' },
      { term: 'Sistemas distribuídos', level: 'partial' },
      { term: 'Integrações', level: 'has' },
      { term: 'EF Core', level: 'partial' },
      { term: 'Observabilidade', level: 'partial' },
      { term: 'ASP.NET Core', level: 'has' },
      { term: 'Testes unitários', level: 'has' },
      { term: 'JWT/OAuth', level: 'gap' },
      { term: 'MongoDB', level: 'gap' },
    ],
    reminders: { returnDays: 7, nextEmailAt: nextMonday.toISOString() },
  };
}
