import { describe, expect, it } from 'vitest';
import { store, Ts } from '../test/fakeFirestore';
import { user } from '../test/builders';
import { importBackupData, exportAllData } from './backupService';
import { createLoanMovement, createPocketRepayment, updateLoanMovement } from './loanService';
import { purgeOldNotifications } from './notificationService';
import { createProject, updateProject } from './projectService';
import { addDirectPayment, addTransaction, deleteTransaction, restoreTransaction, updateTransaction } from './transactionService';
import type { Transaction } from '../types';

const actor = { id: 'ana', name: 'Ana' };
const base = {
  amount: 100, project: 'Obra', projectId: 'p1', categoryId: 'c1', categoryName: 'C', userId: 'ana', registeredBy: 'beto',
  registeredByName: 'Beto', description: 'Cemento', date: new Date(2026, 8, 25, 20),
};
const expense = { ...base, type: 'expense' as const };
const read = (id: string): Transaction => {
  const d = store.transactions[id];
  return { ...d, id, date: d.date.toDate(), createdAt: d.createdAt.toDate(), dueDate: d.dueDate?.toDate() ?? null };
};
const audits = () => Object.values(store.auditLog ?? {}) as any[];

describe('movimientos vinculados', () => {
  it('editar el gasto cambia también el aporte', async () => {
    const id = await addDirectPayment(expense, { ...base, type: 'contribution' });
    const linkedId = store.transactions[id].linkedTransactionId;
    await updateTransaction({ ...expense, id, amount: 250, date: new Date(2026, 8, 1), updatedBy: 'ana', updatedByName: 'Ana', linkedContribution: { id: linkedId, description: 'Aporte' }, before: read(id) });
    expect(read(linkedId)).toMatchObject({ amount: 250, date: new Date(2026, 8, 1) });
  });
  it('eliminar borra los dos y deshacer los devuelve idénticos, con foto', async () => {
    const id = await addDirectPayment(expense, { ...base, type: 'contribution' });
    store.transactions[id].hasReceipt = true;
    store.receipts = { [id]: { image: 'FOTO' } };
    const before = JSON.stringify([store.transactions, store.receipts]);
    const removed = await deleteTransaction({ id, deletedBy: 'ana', deletedByName: 'Ana', description: 'x', projectName: 'Obra', linkedTransactionId: store.transactions[id].linkedTransactionId, before: read(id) });
    expect([store.transactions, store.receipts]).toEqual([{}, {}]);
    await restoreTransaction(removed, actor);
    expect(JSON.stringify([store.transactions, store.receipts])).toBe(before);
  });
});

describe('préstamos', () => {
  const input = { type: 'loan' as const, amount: 500, lenderName: 'Lucía', lenderUserId: null, date: new Date(2026, 11, 20, 15), dueDate: null, notes: '' };
  it('editar guarda la fecha y la fecha de devolución, y queda en el registro', async () => {
    const id = await createLoanMovement(input, actor);
    await updateLoanMovement(read(id), { ...input, date: new Date(2026, 11, 10), dueDate: new Date(2027, 1, 1) }, actor);
    expect(read(id)).toMatchObject({ date: new Date(2026, 11, 10), dueDate: new Date(2027, 1, 1) });
    expect(audits().pop().changes.map((c: any) => c.field)).toEqual(['date', 'loanDueDate']);
  });
  it('la devolución de bolsillo crea un aporte de quien pagó', async () => {
    const id = await createPocketRepayment({ ...input, type: 'loan_repayment' }, { id: 'caro', name: 'Caro' }, actor);
    expect(read(store.transactions[id].linkedTransactionId)).toMatchObject({ type: 'contribution', userId: 'caro', amount: 500 });
  });
});

it('cambiar un presupuesto queda en el registro; guardar sin cambios no', async () => {
  const data = { name: 'Obra', budget: 100, status: 'active' as const, hasQuota: true, memberIds: null };
  await createProject(data, actor);
  const [id] = Object.keys(store.projects);
  await updateProject({ id, ...data }, data, [], actor);
  expect(audits()).toHaveLength(1);
  await updateProject({ id, ...data }, { ...data, budget: 200, memberIds: ['ana'] }, [user('ana')], actor);
  expect(audits().pop().changes).toEqual([{ field: 'budget', from: 100, to: 200 }, { field: 'members', from: 'Todos', to: 'ana' }]);
});

it('solo borra avisos de más de 60 días', async () => {
  const daysAgo = (n: number) => ({ createdAt: new Ts(new Date(Date.now() - n * 86_400_000)) });
  store.notifications = { vieja: daysAgo(61), reciente: daysAgo(59) };
  await purgeOldNotifications();
  expect(Object.keys(store.notifications)).toEqual(['reciente']);
});

describe('copias de seguridad', () => {
  it('restaurar devuelve lo que había y quita lo que sobra', async () => {
    store.users = { ana: { name: 'Ana', approved: true } };
    const id = await addTransaction(expense);
    const backup = JSON.parse(JSON.stringify(await exportAllData('ana', 'Ana', '')));
    store.transactions[id].amount = 1;
    await addTransaction({ ...expense, description: 'Posterior' });
    expect((await importBackupData(backup, 'ana', 'Ana')).success).toBe(true);
    expect(Object.keys(store.transactions)).toEqual([id]);
    expect(read(id)).toMatchObject({ amount: 100, date: expense.date });
  });
  it('rechaza una copia dañada sin tocar nada', async () => {
    store.users = { ana: { name: 'Ana', approved: true } };
    const id = await addTransaction(expense);
    const backup = await exportAllData('ana', 'Ana', '');
    backup.collections.transactions.count = 99;
    expect((await importBackupData(backup, 'ana')).success).toBe(false);
    expect(store.transactions[id].amount).toBe(100);
  });
});
