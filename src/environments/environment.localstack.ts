import { FunnelEnvironment } from './environment.model';

/**
 * `ng serve -c localstack`: a API local com o login pelo user pool que o `infra/local` do
 * job-funnel cria no LocalStack (Hosted UI, código de autorização e PKCE), no lugar do /dev/token.
 */
export const environment: FunnelEnvironment = {
  name: 'development',
  apiUrl: 'http://localhost:5024',
  auth: {
    kind: 'cognito',
    hostedUi: 'https://localhost.localstack.cloud:4566/_aws/cognito-idp',
    clientId: 'funnel-local',
    redirectUri: 'http://localhost:4200/funnel/signed-in',
  },
};
