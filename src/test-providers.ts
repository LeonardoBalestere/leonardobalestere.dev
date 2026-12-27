import { FUNNEL_LIVE, NO_LIVE } from './app/funnel/data/funnel-live';

/** Nos testes, nada conecta ao hub de verdade; quem testa o quadro ao vivo passa um hub falso. */
export default [{ provide: FUNNEL_LIVE, useValue: NO_LIVE }];
