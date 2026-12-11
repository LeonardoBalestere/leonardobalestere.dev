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
    };

export interface FunnelEnvironment {
  name: 'development' | 'production';
  /** URL base da API do funil, sem barra no fim; nulo deixa o funil só em demonstração. */
  apiUrl: string | null;
  auth: FunnelAuth;
}
