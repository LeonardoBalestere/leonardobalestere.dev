import { FunnelEnvironment } from './environment.model';

/**
 * `ng serve` (configuração development). A API local do job-funnel (`docker compose up`) em
 * Development emite o token do dono em `POST /dev/token`, sem Cognito.
 */
export const environment: FunnelEnvironment = {
  name: 'development',
  apiUrl: 'http://localhost:5024',
  auth: { kind: 'development' },
};
