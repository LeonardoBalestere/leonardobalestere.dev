import { FunnelEnvironment } from './environment.model';

/**
 * Produção: a API pública do job-funnel (`terraform output api_hostname` em infra/base). Sem
 * login, ela responde com o Tenant de demonstração; o login do dono vem com o #23.
 */
export const environment: FunnelEnvironment = {
  name: 'production',
  apiUrl: 'https://api.jobfunnel.leonardobalestere.dev',
  auth: { kind: 'none' },
};
