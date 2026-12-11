import { FunnelEnvironment } from './environment.model';

/**
 * Produção. Enquanto `apiUrl` for nulo, o funil só mostra a demonstração com dados de exemplo.
 * Preencha com os valores de `terraform output sign_in` do job-funnel para ligar o login real.
 */
export const environment: FunnelEnvironment = {
  name: 'production',
  apiUrl: null,
  auth: { kind: 'none' },
};
