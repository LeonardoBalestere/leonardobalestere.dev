import { FunnelEnvironment } from './environment.model';

/**
 * Produção: a API pública do job-funnel (`terraform output api_hostname` em infra/base) e o login
 * do dono pelo Hosted UI do Cognito, com código de autorização e PKCE (`terraform output sign_in`).
 * O client é público (sem segredo). Sem login, a API responde com o Tenant de demonstração.
 */
export const environment: FunnelEnvironment = {
  name: 'production',
  apiUrl: 'https://api.jobfunnel.leonardobalestere.dev',
  auth: {
    kind: 'cognito',
    hostedUi: 'https://job-funnel-262892772589.auth.us-east-1.amazoncognito.com',
    clientId: '7po7s6p6vfigcal9ogr3frr8eb',
    redirectUri: 'https://leonardobalestere.dev/funnel/signed-in',
    signOutUri: 'https://leonardobalestere.dev/funnel',
  },
};
