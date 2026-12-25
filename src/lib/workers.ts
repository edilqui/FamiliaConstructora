import { addDays, format, startOfWeek } from 'date-fns';
import { es } from 'date-fns/locale';
import { parseLocalDate } from './financeFilters';
import type { Transaction, WorkDay, Worker, WorkerRate } from '../types';

export const EXTRA_REASONS = ['Fundición', 'Descarga de material'];
export const EXTRA_AMOUNT = 20_000; // Por persona y por cada motivo; se puede cambiar al anotar

export const dayKey = (date: Date): string => format(date, 'yyyy-MM-dd');
export const dayToDate = (key: string): Date => parseLocalDate(key) ?? new Date();

/** Un solo documento por trabajador y día: dos celulares no pueden anotarlo dos veces */
export const workDayId = (workerId: string, date: string): string => `${workerId}_${date}`;

/** Las siete fechas de la semana, de lunes a domingo */
export function weekOf(date: Date): string[] {
  const monday = startOfWeek(date, { weekStartsOn: 1 });
  return Array.from({ length: 7 }, (_, i) => dayKey(addDays(monday, i)));
}

export function rateOn(rates: WorkerRate[], date: string): number {
  const sorted = [...rates].sort((a, b) => a.from.localeCompare(b.from));
  return (sorted.filter((r) => r.from <= date).pop() ?? sorted[0])?.amount ?? 0;
}

export function applyRateChange(rates: WorkerRate[], from: string, amount: number): WorkerRate[] {
  return [...rates.filter((r) => r.from < from), { from, amount }].sort((a, b) => a.from.localeCompare(b.from));
}

export const dayTotal = (day: Pick<WorkDay, 'amount' | 'extra'>): number => day.amount + day.extra;

export interface WorkerSummary {
  worker: Worker;
  earned: number;
  paid: number;
  balance: number; // Positivo: se le debe. Negativo: recibió por adelantado
  owedDays: WorkDay[]; // Los pagos cubren primero lo más antiguo
  payments: Transaction[]; // Más recientes primero
  history: { transaction: Transaction; amount: number }[]; // Pagos de antes de llevar los días
}

export function summarizeWorker(worker: Worker, workDays: WorkDay[], transactions: Transaction[]): WorkerSummary {
  const days = workDays
    .filter((d) => d.workerId === worker.id && dayTotal(d) > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const payments = transactions
    .filter((t) => t.type === 'expense' && t.workerId === worker.id)
    .sort((a, b) => b.date.getTime() - a.date.getTime());
  const history = transactions
    .flatMap((t) => {
      const share = t.type === 'expense' ? t.workerShares?.find((s) => s.workerId === worker.id) : undefined;
      // Si fue de una sola persona vale el monto actual, por si luego se corrige el gasto
      return share ? [{ transaction: t, amount: t.workerShares!.length === 1 ? t.amount : share.amount }] : [];
    })
    .sort((a, b) => b.transaction.date.getTime() - a.transaction.date.getTime());
  const earned = days.reduce((s, d) => s + dayTotal(d), 0);
  const paid = payments.reduce((s, t) => s + t.amount, 0);

  let covered = paid;
  const owedDays = days.filter((d) => {
    const isPaid = covered >= dayTotal(d);
    covered = Math.max(0, covered - dayTotal(d));
    return !isPaid;
  });
  return { worker, earned, paid, balance: earned - paid, owedDays, payments, history };
}

export interface CrewSummary {
  workers: WorkerSummary[];
  totalOwed: number; // Solo a quienes se les paga con plata
  owedCount: number;
}

export function summarizeCrew(workers: Worker[], workDays: WorkDay[], transactions: Transaction[]): CrewSummary {
  const list = workers
    .map((w) => summarizeWorker(w, workDays, transactions))
    .sort((a, b) => a.worker.name.localeCompare(b.worker.name));
  const owed = list.filter((s) => s.worker.kind === 'paid' && s.balance > 0);
  return { workers: list, totalOwed: owed.reduce((s, w) => s + w.balance, 0), owedCount: owed.length };
}

/** Días de lunes a viernes, ya pasados, en los que no se anotó si vino o no */
export function unmarkedDays(worker: Worker, workDays: WorkDay[], now: Date = new Date()): string[] {
  if (!worker.active) return [];
  const marked = new Set(workDays.filter((d) => d.workerId === worker.id).map((d) => d.date));
  const today = dayKey(now);
  const missing: string[] = [];
  for (let d = dayToDate(worker.startDate); dayKey(d) < today; d = addDays(d, 1)) {
    const weekday = d.getDay();
    if (weekday !== 0 && weekday !== 6 && !marked.has(dayKey(d))) missing.push(dayKey(d));
  }
  return missing;
}

export interface PaidEntry {
  transaction: Transaction;
  amount: number; // Su parte, si el gasto fue de varios
}

/** Todo lo que ha recibido (o aportado con su trabajo), antes y después de llevar los días */
export const paidEntries = (s: WorkerSummary): PaidEntry[] =>
  [...s.payments.map((transaction) => ({ transaction, amount: transaction.amount })), ...s.history]
    .sort((a, b) => b.transaction.date.getTime() - a.transaction.date.getTime());

export interface MonthPaid {
  month: string; // 'yyyy-MM', el mes en que se entregó la plata
  total: number;
  entries: PaidEntry[];
}

/** Más reciente primero. Solo los meses con pagos. */
export function paidByMonth(s: WorkerSummary): MonthPaid[] {
  const months = new Map<string, MonthPaid>();
  for (const entry of paidEntries(s)) {
    const month = format(entry.transaction.date, 'yyyy-MM');
    const item = months.get(month) ?? { month, total: 0, entries: [] };
    item.total += entry.amount;
    item.entries.push(entry);
    months.set(month, item);
  }
  return [...months.values()];
}

/** Lo pagado a cada uno en un periodo: '2026-12', '2026' o '' (todo). Mayor primero. */
export function paidInPeriod(summaries: WorkerSummary[], period: string) {
  return summaries
    .map((s) => ({
      worker: s.worker,
      total: paidByMonth(s).filter((m) => m.month.startsWith(period)).reduce((sum, m) => sum + m.total, 0),
    }))
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total);
}

export interface AttendanceStats {
  since: string | null; // Primer día anotado
  worked: number; // Medio día cuenta 0,5
  absent: number;
  extras: number; // En plata
}

export function attendanceStats(workerId: string, workDays: WorkDay[]): AttendanceStats {
  const days = workDays.filter((d) => d.workerId === workerId);
  const dated = days.filter((d) => d.status !== 'undated').map((d) => d.date).sort();
  return {
    since: dated[0] ?? null,
    worked: days.reduce((s, d) => s + (d.status === 'full' ? 1 : d.status === 'half' ? 0.5 : d.status === 'undated' ? d.count ?? 0 : 0), 0),
    absent: days.filter((d) => d.status === 'absent').length,
    extras: days.reduce((s, d) => s + d.extra, 0),
  };
}

export type Mark = 'full' | 'half' | 'absent';

/**
 * Marcar un día al pintar varios. Si ya estaba igual no se toca: conserva su valor,
 * extra y nota puestos a mano. Devuelve null cuando no hay nada que cambiar.
 */
export function paintDay(worker: Worker, date: string, mark: Mark, reasons: string[], before?: WorkDay): Pick<WorkDay, 'status' | 'amount' | 'extra' | 'extraReason' | 'note'> | null {
  const extra = mark !== 'absent' && worker.allowsExtras ? reasons.length * EXTRA_AMOUNT : 0;
  if (before?.status === mark && (extra === 0 || (before.extra === extra && before.extraReason === reasons.join(' + ')))) return null;
  const rate = rateOn(worker.rates, date);
  return {
    status: mark,
    amount: before?.status === mark ? before.amount : mark === 'full' ? rate : mark === 'half' ? rate / 2 : 0,
    extra,
    extraReason: extra > 0 ? reasons.join(' + ') : '',
    note: before?.status === mark ? before.note : '',
  };
}

/** A quienes toca pagarles (o anotarles su trabajo). Incluye a quien ya no trabaja si quedó pendiente */
export const payable = (summaries: WorkerSummary[]): WorkerSummary[] => summaries.filter((s) => s.balance > 0);

/** Días sin anotar contando hoy: al pagar el viernes, el viernes también importa */
export function daysToMark(worker: Worker, workDays: WorkDay[], now: Date = new Date()): string[] {
  const today = dayKey(now);
  const isWeekday = now.getDay() !== 0 && now.getDay() !== 6;
  const pendingToday = worker.active && isWeekday && worker.startDate <= today
    && !workDays.some((d) => d.workerId === worker.id && d.date === today && d.status !== 'undated');
  return [...unmarkedDays(worker, workDays, now), ...(pendingToday ? [today] : [])];
}

/** El último día con proyecto: el suyo, o el de cualquiera si no tiene */
export function latestPlaceDay(workerId: string, workDays: WorkDay[]): WorkDay | undefined {
  const placed = workDays.filter((d) => d.projectId).sort((a, b) => b.date.localeCompare(a.date));
  return placed.find((d) => d.workerId === workerId) ?? placed[0];
}

/** Hoy lleva la hora actual; un día pasado, el mediodía */
export function paymentTime(date: string, now: Date = new Date()): Date {
  const when = dayToDate(date);
  if (date === dayKey(now)) when.setHours(now.getHours(), now.getMinutes());
  else when.setHours(12);
  return when;
}

const longDay = (key: string) => format(dayToDate(key), "d 'de' MMMM", { locale: es });

/** "Jornales Dago semana 21 al 25 de diciembre", como se venían escribiendo */
export function paymentDescription(name: string, days: WorkDay[]): string {
  const dates = days.filter((d) => d.status !== 'undated').map((d) => d.date).sort();
  if (dates.length === 0) return `Jornales ${name}`;
  const first = dates[0];
  const last = dates[dates.length - 1];
  if (first === last) return `Jornal ${name} ${longDay(first)}`;
  const start = first.slice(0, 7) === last.slice(0, 7) ? String(Number(first.slice(8))) : longDay(first);
  return `Jornales ${name} semana ${start} al ${longDay(last)}`;
}
