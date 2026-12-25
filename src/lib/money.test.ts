import { describe, expect, it } from 'vitest';
import { contribution, project, tx, user } from '../test/builders';
import { getRunningTotals, groupByMonth } from './contributions';
import { amountForMonth, applyCommitmentChange, summarizeCommitment } from './commitments';
import { cashEffect, summarizeLoans } from './loans';
import { summarizePayables } from './payables';
import { computeContributionGoal, computeProjectQuota } from './projectQuota';

const four = ['ana', 'beto', 'caro', 'dani'].map((id) => user(id));

describe('caja', () => {
  it('suma aportes y préstamos, resta gastos y devoluciones', () => {
    const all = [contribution('ana', 1000), tx({ type: 'loan', amount: 500 }), tx({ amount: 300 }), tx({ type: 'loan_repayment', amount: 200 })];
    expect(all.reduce((s, t) => s + cashEffect(t), 0)).toBe(1000);
  });
  it('un pago de bolsillo (gasto + aporte) no la cambia', () => {
    expect(cashEffect(tx({ amount: 80 })) + cashEffect(contribution('ana', 80))).toBe(0);
  });
});

describe('cuota por proyecto', () => {
  const main = project({ id: 'main', budget: 4000, hasQuota: true });
  const done = project({ id: 'done', budget: 9999, status: 'completed' });
  const all = [tx({ projectId: 'done', amount: 400 }), tx({ projectId: 'main', amount: 700 }), contribution('ana', 600), contribution('beto', 50), contribution('tio', 70)];
  const users = [...four, user('tio', 'collaborator')];

  it('al principal le llega lo aportado menos la parte de los demás proyectos', () => {
    const q = computeProjectQuota(main, all, users, [main, done]);
    const of = (id: string) => q.participants.find((p) => p.userId === id)!;
    expect(q.base).toBe(4000);
    expect(of('ana')).toMatchObject({ expected: 1000, given: 500, remaining: 500, surplus: 0 });
    expect(of('beto')).toMatchObject({ given: 0, remaining: 1000 });
    expect(q.othersGiven).toBe(70);
    expect(q.ambiguous).toBe(false);
  });
  it('un proyecto terminado reparte lo gastado, no el presupuesto', () => {
    const q = computeProjectQuota(done, all, users, [main, done]);
    expect(q.base).toBe(400);
    expect(q.participants.every((p) => p.expected === 100)).toBe(true);
  });
  it('solo reparte entre los integrantes elegidos', () => {
    const q = computeProjectQuota({ ...main, memberIds: ['ana', 'beto'] }, all, users, [main, done]);
    expect(q.participants.map((p) => p.userId).sort()).toEqual(['ana', 'beto']);
    expect(q.participants[0].expected).toBe(2000);
  });
  it('avisa si hay dos proyectos principales', () => {
    expect(computeProjectQuota(main, all, users, [main, { ...main, id: 'otro' }]).ambiguous).toBe(true);
  });
  it('lo que falta de la meta coincide con lo que falta en el principal', () => {
    const goal = computeContributionGoal('ana', all, users, [main, done]);
    expect(goal).toMatchObject({ goal: 1100, contributed: 600, remaining: 500 });
  });
});

describe('préstamos', () => {
  const lend = (amount: number, day: number, data = {}) => tx({ type: 'loan', amount, lenderName: 'Mamá', date: new Date(2026, 0, day), ...data });
  it('junta el mismo nombre escrito distinto y descuenta lo devuelto y lo perdonado', () => {
    const s = summarizeLoans([lend(1000, 1), lend(500, 2, { lenderName: 'mama ' }), tx({ type: 'loan_repayment', amount: 300, lenderName: 'MAMÁ' }), tx({ type: 'loan_repayment', amount: 200, forgiven: true, lenderName: 'Mamá' })]);
    expect(s.lenders).toHaveLength(1);
    expect(s.lenders[0]).toMatchObject({ lent: 1500, repaid: 300, forgiven: 200, pending: 1000 });
  });
  it('las devoluciones cubren primero lo más viejo al decidir qué vence', () => {
    const loans = [lend(100, 1, { dueDate: new Date(2026, 1, 1) }), lend(100, 2, { dueDate: new Date(2026, 5, 1) })];
    const now = new Date(2026, 2, 1);
    expect(summarizeLoans(loans, now).overdueCount).toBe(1);
    expect(summarizeLoans([...loans, tx({ type: 'loan_repayment', amount: 100, lenderName: 'Mamá' })], now).overdueCount).toBe(0);
  });
});

describe('compromisos', () => {
  it('un cambio rige desde ese mes y respeta los anteriores', () => {
    const periods = applyCommitmentChange([{ from: '2025-11', amount: 100 }], '2026-01', 200);
    expect(amountForMonth(periods, '2025-12')).toBe(100);
    expect(amountForMonth(periods, '2026-03')).toBe(200);
    const s = summarizeCommitment(periods, [{ amount: 350, date: new Date(2025, 11, 31, 23) }], new Date(2026, 0, 10))!;
    expect(s).toMatchObject({ expected: 400, paid: 350, balance: -50, paidThisMonth: 0 });
  });
});

describe('cuentas por pagar', () => {
  const bill = (supplierName: string, amount: number, day: number, status: 'pending' | 'paid' = 'pending') =>
    ({ id: `${supplierName}${day}`, supplierName, description: '', amount, dueDate: new Date(2026, 0, day), status });
  it('suma lo pendiente por proveedor; lo que vence hoy no está vencido', () => {
    const s = summarizePayables([bill('Ferretería', 100, 9), bill('ferreteria ', 50, 10), bill('Otro', 999, 1, 'paid')], new Date(2026, 0, 10, 20));
    expect(s).toMatchObject({ totalPending: 150, overdueCount: 1, overdueAmount: 100 });
    expect(s.bySupplier).toHaveLength(1);
  });
});

describe('aportes', () => {
  it('acumula en orden de fecha y agrupa por mes local', () => {
    const late = contribution('ana', 10, { date: new Date(2026, 0, 31, 23) });
    const early = contribution('ana', 5, { date: new Date(2026, 0, 1) });
    expect(getRunningTotals([late, early]).get(late.id)).toBe(15);
    expect(groupByMonth([late, early]).map((g) => [g.key, g.total])).toEqual([['2026-01', 15]]);
  });
});
