import type { Transaction } from '../types';
import { materialKey } from './materials';

// Menos de un día: un jornal igual pagado cada día a la misma hora no es un repetido
const WINDOW_MS = 18 * 60 * 60 * 1000;

interface Candidate {
  amount: number;
  description: string;
  projectId: string;
  date: Date;
}

/** Gasto ya registrado con el mismo proyecto, monto y nombre, a pocas horas del nuevo */
export function findSimilarExpense(candidate: Candidate, transactions: Transaction[]): Transaction | undefined {
  const key = materialKey(candidate.description);
  return transactions.find((t) =>
    t.type === 'expense' &&
    t.projectId === candidate.projectId &&
    Math.round(t.amount) === Math.round(candidate.amount) &&
    materialKey(t.description ?? '') === key &&
    Math.abs(t.date.getTime() - candidate.date.getTime()) < WINDOW_MS
  );
}
