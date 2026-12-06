import { describe, expect, it } from 'vitest';
import { SEED_BUSINESSES } from '../src/data/seed';
import { SEED_EVENTS } from '../src/data/seed-events';
import { CATEGORIES } from '../src/lib/types';

describe('seed dos 37 estabelecimentos', () => {
  it('tem 37 comércios: 27 ativos e 10 pendentes (a validar em campo)', () => {
    expect(SEED_BUSINESSES).toHaveLength(37);
    expect(SEED_BUSINESSES.filter((b) => b.status === 'ativo')).toHaveLength(27);
    expect(SEED_BUSINESSES.filter((b) => b.status === 'pendente')).toHaveLength(10);
  });

  it('todo comércio tem id único, nome e categoria válida', () => {
    const ids = new Set(SEED_BUSINESSES.map((b) => b.id));
    expect(ids.size).toBe(37);
    const catIds = new Set(CATEGORIES.map((c) => c.id));
    for (const b of SEED_BUSINESSES) {
      expect(b.nome.trim().length).toBeGreaterThan(1);
      expect(catIds.has(b.categoria_id)).toBe(true);
    }
  });

  it('campo ausente é null — nada inventado', () => {
    // Ao menos um comércio sem telefone (dado real do levantamento).
    expect(SEED_BUSINESSES.some((b) => b.telefone === null)).toBe(true);
    expect(SEED_BUSINESSES.some((b) => b.whatsapp === null)).toBe(true);
    // Horários estruturados só para os 17 com texto parseável; os outros 20
    // ficam sem horário até a validação em campo (nada inventado).
    const withHours = SEED_BUSINESSES.filter((b) => b.horario !== null);
    expect(withHours.length).toBe(17);
  });

  it('eventos: Réveillon 31/12/2026 com data exata', () => {
    expect(SEED_EVENTS).toHaveLength(3);
    const reveillon = SEED_EVENTS.find((e) => e.id === 'EV-001');
    expect(reveillon?.titulo).toBe('Réveillon Retro');
    expect(reveillon?.data).toBe('2026-12-31');
  });
});
