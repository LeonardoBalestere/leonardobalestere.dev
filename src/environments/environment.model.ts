/** Como o dono entra: nenhum login, o emissor local da API em Development, ou o Cognito. */
export type FunnelAuth =
  | { kind: 'none' }
  | { kind: 'development' }
  | {
      kind: 'cognito';
      /** Domínio do Hosted UI, ex.: https://auth.exemplo.com */
      hostedUi: string;
      clientId: string;
      /** Deve estar nos callback_urls do user pool. */
      redirectUri: string;
      /**
       * Deve estar nos logout_urls do user pool. Com ele, sair também encerra a sessão do Hosted UI,
       * e o próximo login pede a senha de novo; sem ele, sair só apaga o token da aba.
       */
      signOutUri?: string;
    };

export interface FunnelEnvironment {
  name: 'development' | 'production';
  /** URL base da API do funil, sem barra no fim; nulo deixa o funil só em demonstração. */
  apiUrl: string | null;
  auth: FunnelAuth;
}
