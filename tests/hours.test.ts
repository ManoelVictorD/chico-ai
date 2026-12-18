import { describe, expect, it } from 'vitest';
import { formatHours, isOpenNow, openStatus, toMinutes } from '../src/lib/hours';
import type { WeekHours } from '../src/lib/types';

const SEG_SAB: WeekHours = {
  dom: null,
  seg: ['08:00', '19:00'],
  ter: ['08:00', '19:00'],
  qua: ['08:00', '19:00'],
  qui: ['08:00', '19:00'],
  sex: ['08:00', '19:00'],
  sab: ['08:00', '14:00'],
};

const MADRUGADA: WeekHours = {
  dom: ['08:00', '01:00'],
  seg: ['08:00', '01:00'],
  ter: null,
  qua: null,
  qui: null,
  sex: null,
  sab: null,
};

// 2026-12-07 é segunda-feira; 2026-12-06 é domingo.
const seg10h = new Date('2026-12-07T10:00:00');
const seg20h = new Date('2026-12-07T20:00:00');
const dom10h = new Date('2026-12-06T10:00:00');
const seg0030 = new Date('2026-12-07T00:30:00');

describe('toMinutes', () => {
  it('converte HH:MM para minutos', () => {
    expect(toMinutes('08:00')).toBe(480);
    expect(toMinutes('19:30')).toBe(1170);
    expect(toMinutes('01:00')).toBe(60);
  });
});

describe('isOpenNow', () => {
  it('aberto no horário, fechado fora dele e no dia sem horário', () => {
    expect(isOpenNow(SEG_SAB, seg10h)).toBe(true);
    expect(isOpenNow(SEG_SAB, seg20h)).toBe(false);
    expect(isOpenNow(SEG_SAB, dom10h)).toBe(false);
    expect(isOpenNow(null, seg10h)).toBe(false);
  });

  it('cruza a meia-noite: aberto de madrugada pelo dia anterior', () => {
    expect(isOpenNow(MADRUGADA, seg0030)).toBe(true);
    expect(isOpenNow(MADRUGADA, seg20h)).toBe(true);
    expect(isOpenNow(MADRUGADA, new Date('2026-12-08T02:00:00'))).toBe(false);
  });
});

describe('openStatus', () => {
  it('rotula aberto/fechado com a hora de referência', () => {
    const aberto = openStatus(SEG_SAB, seg10h);
    expect(aberto.aberto).toBe(true);
    expect(aberto.rotulo).toContain('fecha às 19:00');
    const fechado = openStatus(SEG_SAB, seg20h);
    expect(fechado.aberto).toBe(false);
    expect(fechado.rotulo).toContain('abre');
    expect(openStatus(null).rotulo).toBe('Horário não informado');
  });
});

describe('formatHours', () => {
  it('agrupa dias com o mesmo horário', () => {
    expect(formatHours(SEG_SAB)).toBe('seg–sex 08:00–19:00 · sáb 08:00–14:00');
    expect(formatHours(null)).toBe('Horário não informado');
  });
});

describe('fronteiras de abertura/fechamento (mutante morto 18/12/2026)', () => {
  it('no minuto exato da abertura já está aberto; no do fechamento, fechado', () => {
    expect(isOpenNow(SEG_SAB, new Date('2026-12-07T08:00:00'))).toBe(true);
    expect(isOpenNow(SEG_SAB, new Date('2026-12-07T19:00:00'))).toBe(false);
    expect(openStatus(SEG_SAB, new Date('2026-12-07T08:00:00')).aberto).toBe(true);
    expect(openStatus(SEG_SAB, new Date('2026-12-07T19:00:00')).aberto).toBe(false);
  });
});
