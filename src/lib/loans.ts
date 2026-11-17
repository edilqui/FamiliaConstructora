import { startOfDay } from 'date-fns';
import type { Transaction, TransactionType } from '../types';

// Cuánto cambia la caja con cada movimiento
export const cashEffect = (t: Pick<Transaction, 'type' | 'amount'>): number =>
  t.type === 'contribution' || t.type === 'loan' ? t.amount : -t.amount;

export const isLoanType = (type: TransactionType) => type === 'loan' || type === 'loan_repayment';

export const TYPE_LABEL: Record<TransactionType, string> = {
  contribution: 'Aporte',
  expense: 'Gasto',
  loan: 'Préstamo',
  loan_repayment: 'Devolución',
};

// "Mamá", "mama " y "MAMÁ" son la misma persona
export const lenderKey = (name: string) =>
  name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export const buildLoanDescription = (lenderName: string, detail?: string) =>
  detail ? `Préstamo de ${lenderName}: ${detail}` : `Préstamo de ${lenderName}`;

export interface LenderSummary {
  key: string;
  name: string;
  userId: string | null;
  lent: number; // Total prestado
  repaid: number; // Devuelto en plata
  forgiven: number; // Perdonado (pasó a ser aporte)
  pending: number; // Lo que se le debe
  movements: Transaction[]; // Más recientes primero
  nextDue: Date | null; // Fecha de devolución más próxima de lo pendiente
  overdue: boolean;
}

export interface LoansSummary {
  totalPending: number;
  overdueCount: number;
  lenders: LenderSummary[]; // Mayor deuda primero; los saldados al final
}

export function summarizeLoans(transactions: Transaction[], now: Date = new Date()): LoansSummary {
  const lenders = new Map<string, LenderSummary>();
  for (const t of transactions) {
    if (!isLoanType(t.type) || !t.lenderName) continue;
    const key = lenderKey(t.lenderName);
    const l = lenders.get(key) ?? {
      key, name: t.lenderName.trim(), userId: null, lent: 0, repaid: 0, forgiven: 0, pending: 0,
      movements: [], nextDue: null, overdue: false,
    };
    if (t.lenderUserId) l.userId = t.lenderUserId;
    if (t.type === 'loan') l.lent += t.amount;
    else if (t.forgiven) l.forgiven += t.amount;
    else l.repaid += t.amount;
    l.movements.push(t);
    lenders.set(key, l);
  }

  const today = startOfDay(now);
  for (const l of lenders.values()) {
    l.pending = Math.max(0, l.lent - l.repaid - l.forgiven);
    l.movements.sort((a, b) => b.date.getTime() - a.date.getTime());
    if (l.pending > 0) {
      // Las devoluciones pagan primero los préstamos más antiguos: la fecha que sigue
      // es la del préstamo más antiguo que aún no se ha cubierto
      let covered = l.repaid + l.forgiven;
      const loans = l.movements.filter((t) => t.type === 'loan').sort((a, b) => a.date.getTime() - b.date.getTime());
      for (const loan of loans) {
        if (covered >= loan.amount) { covered -= loan.amount; continue; }
        covered = 0;
        if (loan.dueDate && (!l.nextDue || loan.dueDate < l.nextDue)) l.nextDue = loan.dueDate;
      }
      l.overdue = !!l.nextDue && startOfDay(l.nextDue) < today;
    }
  }

  const list = Array.from(lenders.values()).sort((a, b) => b.pending - a.pending || a.name.localeCompare(b.name));
  return {
    totalPending: list.reduce((s, l) => s + l.pending, 0),
    overdueCount: list.filter((l) => l.overdue).length,
    lenders: list,
  };
}
