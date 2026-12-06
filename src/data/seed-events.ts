// Eventos da cidade (seed) — só o que o estudo confirmou. Data exata só
// quando conhecida; nos demais, só o período em texto (nada inventado).
import type { BusinessEvent } from '../lib/types';

export const SEED_EVENTS: BusinessEvent[] = [
  {
    id: 'EV-001',
    titulo: 'Réveillon Retro',
    data_texto: '31 de dezembro de 2026',
    data: '2026-12-31',
    descricao: 'Réveillon com entrada franca e DJ no Zill Lounge Bar.',
    local: 'Zill Lounge Bar — Praça Wan Dick Dumont',
    business_id: 'FD-018',
  },
  {
    id: 'EV-002',
    titulo: 'Festa do Divino Espírito Santo e Nossa Senhora da Conceição',
    data_texto: 'Meados de julho',
    data: null,
    descricao: 'A festa tradicional da cidade, padroeira Nossa Senhora da Conceição.',
    local: 'Centro — Praça da Matriz',
    business_id: null,
  },
  {
    id: 'EV-003',
    titulo: 'Folia de Reis',
    data_texto: 'Janeiro',
    data: null,
    descricao: 'Folia de Reis de Natal — tradição da cidade.',
    local: 'Francisco Dumont',
    business_id: null,
  },
];
