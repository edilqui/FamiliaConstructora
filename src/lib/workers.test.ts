import { describe, expect, it } from 'vitest';
import { contribution, tx } from '../test/builders';
import { applyRateChange, attendanceStats, daysToMark, latestPlaceDay, paidByMonth, paidInPeriod, paintDay, paymentDescription, rateOn, summarizeCrew, summarizeWorker, unmarkedDays, weekOf } from './workers';
import type { WorkDay, Worker } from '../types';

const worker = (data: Partial<Worker> = {}): Worker => ({
  id: 'dago', name: 'Dago', kind: 'paid', userId: null, allowsExtras: true, active: true,
  rates: [{ from: '2026-12-21', amount: 60000 }], startDate: '2026-12-21', ...data,
});
const day = (date: string, data: Partial<WorkDay> = {}): WorkDay => ({
  id: `dago_${date}`, workerId: 'dago', date, status: 'full', amount: 60000, extra: 0, extraReason: '', note: '', projectId: 'p1', ...data,
});
const week = ['21', '22', '23', '24', '25'].map((d) => day(`2026-12-${d}`, ['23', '24'].includes(d) ? { extra: 20000 } : {}));
const pay = (amount: number) => tx({ amount, workerId: 'dago' });

describe('lo que se le debe a un trabajador', () => {
  it('suma días y extras, y descuenta los adelantos', () => {
    expect(summarizeWorker(worker(), week, [pay(158000), pay(50000)])).toMatchObject({ earned: 340000, paid: 208000, balance: 132000 });
  });
  it('un día que no vino no se debe, y medio día vale la mitad', () => {
    const days = [day('2026-12-21', { status: 'absent', amount: 0 }), day('2026-12-22', { status: 'half', amount: 30000 })];
    const s = summarizeWorker(worker(), days, []);
    expect(s.balance).toBe(30000);
    expect(s.owedDays.map((d) => d.date)).toEqual(['2026-12-22']);
  });
  it('el pago cubre primero los días más viejos', () => {
    expect(summarizeWorker(worker(), week, [pay(130000)]).owedDays.map((d) => d.date)).toEqual(['2026-12-23', '2026-12-24', '2026-12-25']);
  });
  it('si recibió más de lo trabajado queda debiendo, y no reduce lo que se debe a otros', () => {
    const other = worker({ id: 'jon', name: 'Jonier' });
    const crew = summarizeCrew([worker(), other], [...week.map((d) => ({ ...d, workerId: 'jon' }))], [pay(50000)]);
    expect(crew.workers.map((w) => w.balance)).toEqual([-50000, 340000]);
    expect(crew).toMatchObject({ totalOwed: 340000, owedCount: 1 });
  });
  it('quien aporta con su trabajo no suma a la deuda, y su aporte no cuenta como pago', () => {
    const juan = worker({ kind: 'contribution', userId: 'juan' });
    const crew = summarizeCrew([juan], week, [contribution('juan', 340000)]);
    expect(crew.totalOwed).toBe(0);
    expect(crew.workers[0].balance).toBe(340000);
  });
});

it('los pagos viejos se ven en el historial, pero no cambian lo que se debe', () => {
  const both = tx({ amount: 100000, workerShares: [{ workerId: 'dago', amount: 50000 }, { workerId: 'jon', amount: 50000 }] });
  const corrected = tx({ amount: 80000, workerShares: [{ workerId: 'dago', amount: 60000 }] });
  const s = summarizeWorker(worker(), week, [both, corrected]);
  expect(s).toMatchObject({ paid: 0, balance: 340000 });
  expect(s.history.map((h) => h.amount).sort()).toEqual([50000, 80000]);
});

it('distingue los días sin anotar: solo lunes a viernes ya pasados, desde que empezó', () => {
  const now = new Date(2026, 11, 29, 8);
  expect(unmarkedDays(worker(), week.slice(0, 3), now)).toEqual(['2026-12-24', '2026-12-25', '2026-12-28']);
  expect(unmarkedDays(worker({ active: false }), [], now)).toEqual([]);
});

it('la semana va de lunes a domingo', () => {
  expect(weekOf(new Date(2026, 11, 27))).toEqual(weekOf(new Date(2026, 11, 21)));
  expect(weekOf(new Date(2026, 11, 25))[0]).toBe('2026-12-21');
});

it('el valor del día cambia solo desde su fecha', () => {
  const rates = applyRateChange([{ from: '2026-12-21', amount: 60000 }], '2027-01-04', 70000);
  expect([rateOn(rates, '2026-12-01'), rateOn(rates, '2027-01-03'), rateOn(rates, '2027-01-04')]).toEqual([60000, 60000, 70000]);
});

it('describe el pago como se venía escribiendo', () => {
  expect(paymentDescription('Dago', week)).toBe('Jornales Dago semana 21 al 25 de diciembre');
  expect(paymentDescription('Dago', [day('2026-11-30'), day('2026-12-04')])).toBe('Jornales Dago semana 30 de noviembre al 4 de diciembre');
  expect(paymentDescription('Dago', [day('2026-12-24')])).toBe('Jornal Dago 24 de diciembre');
  expect(paymentDescription('Papá', [day('2026-12-24', { status: 'undated' })])).toBe('Jornales Papá');
});

describe('lo pagado por mes', () => {
  const old = tx({ amount: 100000, date: new Date(2026, 10, 30, 23), workerShares: [{ workerId: 'dago', amount: 50000 }, { workerId: 'jon', amount: 50000 }] });
  const recent = tx({ amount: 158000, workerId: 'dago', date: new Date(2026, 11, 1, 0, 30) });
  const lastYear = tx({ amount: 20000, date: new Date(2025, 11, 5), workerShares: [{ workerId: 'dago', amount: 20000 }] });
  const crew = summarizeCrew([worker(), worker({ id: 'jon', name: 'Jonier' })], week, [old, recent, lastYear]).workers;

  it('junta lo viejo y lo nuevo, solo con su parte, en el mes en que se entregó', () => {
    expect(paidByMonth(crew[0]).map((m) => [m.month, m.total])).toEqual([['2026-12', 158000], ['2026-11', 50000], ['2025-12', 20000]]);
  });
  it('filtra por mes, por año o todo, y omite a quien no recibió', () => {
    const totals = (period: string) => paidInPeriod(crew, period).map((r) => [r.worker.name, r.total]);
    expect(totals('2026-12')).toEqual([['Dago', 158000]]);
    expect(totals('2026')).toEqual([['Dago', 208000], ['Jonier', 50000]]);
    expect(totals('')).toEqual([['Dago', 228000], ['Jonier', 50000]]);
  });
});

it('cuenta días, faltas y extras solo de esa persona', () => {
  const days = [...week, day('2026-12-28', { status: 'half', amount: 30000 }), day('2026-12-29', { status: 'absent', amount: 0 }), day('2026-12-30', { workerId: 'jon' })];
  expect(attendanceStats('dago', days)).toEqual({ since: '2026-12-21', worked: 5.5, absent: 1, extras: 40000 });
});

describe('marcar varios días', () => {
  it('usa el valor del día y los extras, y a quien no recibe extras no se los pone', () => {
    expect(paintDay(worker(), '2026-12-22', 'full', ['Fundición'])).toMatchObject({ status: 'full', amount: 60000, extra: 20000, extraReason: 'Fundición' });
    expect(paintDay(worker({ allowsExtras: false }), '2026-12-22', 'half', ['Fundición'])).toMatchObject({ amount: 30000, extra: 0, extraReason: '' });
    expect(paintDay(worker(), '2026-12-22', 'absent', ['Fundición'])).toMatchObject({ amount: 0, extra: 0 });
  });
  it('no borra un valor, extra o nota puestos a mano si el día ya estaba igual', () => {
    const before = day('2026-12-22', { amount: 70000, extra: 15000, note: 'hasta tarde' });
    expect(paintDay(worker(), '2026-12-22', 'full', [], before)).toBeNull();
    expect(paintDay(worker(), '2026-12-22', 'full', ['Fundición'], before)).toMatchObject({ amount: 70000, extra: 20000, note: 'hasta tarde' });
  });
});

it('al pagar avisa también si falta anotar hoy, menos el fin de semana', () => {
  const friday = new Date(2026, 11, 25, 17);
  expect(daysToMark(worker(), week.slice(0, 4), friday)).toEqual(['2026-12-25']);
  expect(daysToMark(worker(), week, friday)).toEqual([]);
  expect(daysToMark(worker(), week, new Date(2026, 11, 26, 9))).toEqual([]);
  expect(daysToMark(worker({ active: false }), [], friday)).toEqual([]);
});

it('el pago toma el proyecto del último día de esa persona', () => {
  const days = [day('2026-12-21', { projectId: 'p2' }), day('2026-12-24', { workerId: 'jon', projectId: 'p1' })];
  expect(latestPlaceDay('dago', days)?.projectId).toBe('p2');
  expect(latestPlaceDay('nuevo', days)?.projectId).toBe('p1');
});
