import { DashboardSummary } from '../funnel.models';

/**
 * Números de exemplo do cabeçalho, até a rodada da busca e os e-mails terem API; a tela os marca
 * como exemplo. As Opportunities e o painel vêm sempre da API (a demonstração é o Tenant de
 * demonstração).
 */

function daysAgo(days: number, hour = 9, minute = 0): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

export function createSampleSummary(): DashboardSummary {
  const nextMonday = new Date();
  nextMonday.setDate(nextMonday.getDate() + ((8 - nextMonday.getDay()) % 7 || 7));
  nextMonday.setHours(8, 0, 0, 0);

  return {
    updatedAt: daysAgo(0, new Date().getHours(), Math.max(new Date().getMinutes() - 2, 0)),
    lastRun: { at: daysAgo(0, 7, 41), newJobs: 9, pendingTerms: 2 },
    reminders: { returnDays: 7, nextEmailAt: nextMonday.toISOString() },
  };
}
