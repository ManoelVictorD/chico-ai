// Horários de funcionamento: "aberto agora", formatação e próxima abertura.
// Horário é dado estruturado (WeekHours); fecha menor que abre = fecha na
// madrugada do dia seguinte (ex.: ["08:00","01:00"]).

import { DAYS, DAY_SHORT, type DayOfWeek, type WeekHours } from './types';

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function dayIndex(date: Date): number {
  return date.getDay(); // 0 = domingo, igual a DAYS
}

/** O comércio está aberto neste instante? Checa o intervalo de hoje e, para
 *  intervalos que cruzam a meia-noite, a sobra do dia anterior. */
export function isOpenNow(hours: WeekHours | null, now: Date = new Date()): boolean {
  if (!hours) return false;
  const today = DAYS[dayIndex(now)];
  const yesterday = DAYS[(dayIndex(now) + 6) % 7];
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const todayRange = hours[today];
  if (todayRange) {
    const [open, close] = todayRange.map(toMinutes);
    if (close > open) {
      if (nowMin >= open && nowMin < close) return true;
    } else if (close <= open) {
      // Fecha na madrugada: a parte da noite pertence a hoje...
      if (nowMin >= open) return true;
      // ...e a parte da madrugada é checada no intervalo de ontem, abaixo.
    }
  }

  const yRange = hours[yesterday];
  if (yRange) {
    const [open, close] = yRange.map(toMinutes);
    if (close <= open && nowMin < close) return true;
  }
  return false;
}

export interface OpenStatus {
  aberto: boolean;
  /** Texto curto para o card: "Aberto agora · fecha às 22:00" etc. */
  rotulo: string;
  /** Hora de fechamento de hoje (se aberto) ou de abertura (se fechado). */
  horaReferencia: string | null;
}

export function openStatus(hours: WeekHours | null, now: Date = new Date()): OpenStatus {
  if (!hours) {
    return { aberto: false, rotulo: 'Horário não informado', horaReferencia: null };
  }
  const today = DAYS[dayIndex(now)];
  const yesterday = DAYS[(dayIndex(now) + 6) % 7];
  const nowMin = now.getHours() * 60 + now.getMinutes();

  // Aberto agora? (mesma lógica de isOpenNow, mas guardando o fechamento)
  const todayRange = hours[today];
  if (todayRange) {
    const [open, close] = todayRange.map(toMinutes);
    if (close > open && nowMin >= open && nowMin < close) {
      return { aberto: true, rotulo: `Aberto agora · fecha às ${todayRange[1]}`, horaReferencia: todayRange[1] };
    }
    if (close <= open && nowMin >= open) {
      return { aberto: true, rotulo: `Aberto agora · fecha às ${todayRange[1]}`, horaReferencia: todayRange[1] };
    }
  }
  const yRange = hours[yesterday];
  if (yRange) {
    const [open, close] = yRange.map(toMinutes);
    if (close <= open && nowMin < close) {
      return { aberto: true, rotulo: `Aberto agora · fecha às ${yRange[1]}`, horaReferencia: yRange[1] };
    }
  }

  // Fechado: procura a próxima abertura (hoje ainda, ou nos próximos 7 dias).
  for (let offset = 0; offset < 7; offset++) {
    const day = DAYS[(dayIndex(now) + offset) % 7];
    const range = hours[day];
    if (!range) continue;
    const [open] = range.map(toMinutes);
    if (offset === 0 && open <= nowMin) continue; // a abertura de hoje já passou
    const quando = offset === 0 ? 'hoje' : DAY_SHORT[day];
    return {
      aberto: false,
      rotulo: `Fechado · abre ${quando} às ${range[0]}`,
      horaReferencia: range[0],
    };
  }
  return { aberto: false, rotulo: 'Fechado', horaReferencia: null };
}

interface Group {
  days: DayOfWeek[];
  open: string;
  close: string;
}

/** "seg–sáb 05:00–22:00 · dom 06:00–22:00" — agrupa dias consecutivos com o
 *  mesmo horário; "todos os dias" quando os 7 dias são iguais. */
export function formatHours(hours: WeekHours | null): string {
  if (!hours) return 'Horário não informado';
  const groups: Group[] = [];
  for (const day of DAYS) {
    const range = hours[day];
    if (!range) continue;
    const last = groups[groups.length - 1];
    if (last && last.open === range[0] && last.close === range[1]) {
      last.days.push(day);
    } else {
      groups.push({ days: [day], open: range[0], close: range[1] });
    }
  }
  if (groups.length === 0) return 'Horário não informado';
  if (groups.length === 1 && groups[0].days.length === 7) {
    return `Todos os dias ${groups[0].open}–${groups[0].close}`;
  }
  return groups
    .map((g) => {
      const first = DAY_SHORT[g.days[0]];
      const lastDay = DAY_SHORT[g.days[g.days.length - 1]];
      const daysLabel = g.days.length === 1 ? first : `${first}–${lastDay}`;
      return `${daysLabel} ${g.open}–${g.close}`;
    })
    .join(' · ');
}
