import type { Project, Transaction, User } from '../types';

let next = 0;
export const tx = (data: Partial<Transaction>): Transaction => ({
  id: `t${++next}`, amount: 0, project: 'Obra', type: 'expense', projectId: 'p1', categoryId: 'c1', categoryName: 'Materiales',
  userId: 'ana', registeredBy: 'ana', date: new Date(2026, 0, 15, 10), description: 'Movimiento', createdAt: new Date(2026, 0, 15, 10), ...data,
});
export const contribution = (userId: string, amount: number, data: Partial<Transaction> = {}) =>
  tx({ type: 'contribution', userId, amount, projectId: null, categoryId: null, categoryName: 'N/A', ...data });
export const user = (id: string, role: User['role'] = 'member'): User => ({ id, name: id, email: '', approved: true, role });
export const project = (data: Partial<Project>): Project => ({ id: 'p1', name: 'Obra', budget: 0, status: 'active', ...data });
