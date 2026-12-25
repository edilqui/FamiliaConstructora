import { format } from 'date-fns';

/** Al pasar la fecha a hoy, una hora que aún no llega se ajusta a la actual */
export function timeForDate(date: string, time: string, now: Date = new Date()): string {
  const current = format(now, 'HH:mm');
  return date === format(now, 'yyyy-MM-dd') && time > current ? current : time;
}
