import { expect, it } from 'vitest';
import { store } from '../test/fakeFirestore';
import { exportAllData } from './backupService';
import { addUndatedDays, createWorker, payCrew, payWorker, saveAttendance, saveWorkerDays, updateWorker, type PaymentSource, type WorkDayDraft } from './workerService';
import { summarizeWorker } from '../lib/workers';
import { cashEffect } from '../lib/loans';
import type { Transaction, WorkDay, Worker } from '../types';

const actor = { id: 'ana', name: 'Ana' };
const input = { name: 'Dago', kind: 'paid' as const, userId: null, allowsExtras: true, rate: 60000, rateFrom: '2026-12-21' };
const draft = (data: Partial<WorkDayDraft> = {}): WorkDayDraft =>
  ({ status: 'full', amount: 60000, extra: 0, extraReason: '', note: '', projectId: 'p1', ...data });
const docs = <T>(name: string): T[] => Object.entries(store[name] ?? {}).map(([id, d]: any) => ({ ...d, id, ...(d.date?.toDate ? { date: d.date.toDate() } : {}) }));
const newWorker = async () => {
  await createWorker(input, actor);
  return docs<Worker>('workers')[0];
};
const pay = (worker: Worker, amount: number, source: PaymentSource) => payWorker({
  worker, amount, source, description: 'Adelanto Dago', notes: '', date: new Date(2026, 11, 24),
  category: { id: 'c1', name: 'Jornales' }, project: { id: 'p1', name: 'Obra' },
}, actor);
const balance = (worker: Worker) => summarizeWorker(worker, docs<WorkDay>('workDays'), docs<Transaction>('transactions')).balance;

it('anotar dos veces el mismo día lo corrige, no lo duplica', async () => {
  const worker = await newWorker();
  await saveAttendance('2026-12-21', [{ worker, after: draft() }], actor);
  await saveAttendance('2026-12-21', [{ worker, before: docs<WorkDay>('workDays')[0], after: draft({ status: 'half', amount: 30000 }) }], actor);
  expect(balance(worker)).toBe(30000);
  await saveAttendance('2026-12-21', [{ worker, after: null }], actor);
  expect(docs('workDays')).toHaveLength(0);
});

it('un adelanto prestado baja lo que se le debe, deja la deuda con quien prestó y no mueve la caja', async () => {
  const worker = await newWorker();
  await saveAttendance('2026-12-21', [{ worker, after: draft() }], actor);
  await pay(worker, 50000, { kind: 'loan', lenderName: 'Eli', lenderUserId: 'eli' });
  const saved = docs<Transaction>('transactions');
  expect(balance(worker)).toBe(10000);
  expect(saved.map((t) => t.type).sort()).toEqual(['expense', 'loan']);
  expect(saved.find((t) => t.type === 'loan')).toMatchObject({ lenderName: 'Eli', amount: 50000 });
  expect(saved.reduce((s, t) => s + cashEffect(t), 0)).toBe(0);
});

it('el trabajo de un socio queda como gasto y como aporte suyo, sin mover la caja', async () => {
  const worker = await newWorker();
  await pay(worker, 360000, { kind: 'pocket', payer: { id: 'juan', name: 'Juan' } });
  const saved = docs<Transaction>('transactions');
  expect(saved.find((t) => t.type === 'contribution')).toMatchObject({ userId: 'juan', amount: 360000 });
  expect(saved.find((t) => t.type === 'contribution')).not.toHaveProperty('workerId');
  expect(saved.reduce((s, t) => s + cashEffect(t), 0)).toBe(0);
});

it('subir el jornal corrige los días desde esa fecha y respeta los anteriores y los valores a mano', async () => {
  const worker = await newWorker();
  const mark = (date: string, amount: number) => saveAttendance(date, [{ worker, after: draft({ amount }) }], actor);
  await mark('2026-12-21', 60000);
  await mark('2026-12-22', 60000);
  await mark('2026-12-23', 45000);
  await updateWorker(worker, { ...input, rate: 70000, rateFrom: '2026-12-22' }, docs<WorkDay>('workDays'), actor);
  expect(docs<WorkDay>('workDays').map((d) => d.amount)).toEqual([60000, 70000, 45000]);
});

it('los días sin fecha se deben, y todo entra en la copia de seguridad', async () => {
  const worker = await newWorker();
  await addUndatedDays(worker, { count: 3, amount: 150000, date: '2026-12-25', note: '' }, actor);
  expect(balance(worker)).toBe(150000);
  const backup = await exportAllData('ana', 'Ana', '');
  expect([backup.collections.workers.count, backup.collections.workDays.count]).toEqual([1, 1]);
});

it('varios días de una persona se guardan y se borran juntos, con un solo registro', async () => {
  const worker = await newWorker();
  const logs = docs('auditLog').length;
  await saveWorkerDays(worker, [{ date: '2026-12-21', after: draft() }, { date: '2026-12-22', after: draft({ extra: 20000 }) }], actor);
  expect(balance(worker)).toBe(140000);
  expect(docs('auditLog')).toHaveLength(logs + 1);
  await saveWorkerDays(worker, [{ date: '2026-12-21', before: docs<WorkDay>('workDays')[0], after: null }], actor);
  expect(balance(worker)).toBe(80000);
});

it('pagar la semana deja a todos al día: la caja paga a unos y el socio queda con su aporte', async () => {
  await createWorker(input, actor);
  await createWorker({ ...input, name: 'Juan', kind: 'contribution', userId: 'juan', rate: 90000 }, actor);
  const [dago, juan] = ['Dago', 'Juan'].map((n) => docs<Worker>('workers').find((w) => w.name === n)!);
  await saveAttendance('2026-12-21', [{ worker: dago, after: draft() }, { worker: juan, after: draft({ amount: 90000 }) }], actor);
  const common = { notes: '', date: new Date(2026, 11, 25), category: { id: 'c1', name: 'Jornales' }, project: { id: 'p1', name: 'Obra' } };
  const notices = docs('notifications').length;
  await payCrew([
    { ...common, worker: dago, amount: 60000, description: 'Jornal Dago', source: { kind: 'box' } },
    { ...common, worker: juan, amount: 90000, description: 'Jornal Juan', source: { kind: 'pocket', payer: { id: 'juan', name: 'Juan' } } },
  ], actor);
  expect([balance(dago), balance(juan)]).toEqual([0, 0]);
  const saved = docs<Transaction>('transactions');
  expect(saved.reduce((s, t) => s + cashEffect(t), 0)).toBe(-60000);
  const contributionTx = saved.find((t) => t.type === 'contribution')!;
  expect(contributionTx).toMatchObject({ userId: 'juan', amount: 90000 });
  expect(saved.find((t) => t.id === contributionTx.linkedTransactionId)).toMatchObject({ workerId: juan.id, linkedTransactionId: contributionTx.id });
  expect(docs('notifications').length - notices).toBeLessThanOrEqual(1);
});
