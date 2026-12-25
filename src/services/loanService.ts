import { deleteField, doc, writeBatch } from 'firebase/firestore';
import { db } from '../config/firebase';
import { commitBatch } from './firestoreWrites';
import { addAuditEntry } from './auditService';
import { addDirectPayment, addTransaction } from './transactionService';
import { diffTransaction } from '../lib/audit';
import { buildLoanDescription } from '../lib/loans';
import type { AuditChange, Transaction } from '../types';

interface Actor {
  id: string;
  name: string;
}

export interface LoanInput {
  type: 'loan' | 'loan_repayment';
  amount: number;
  lenderName: string;
  lenderUserId: string | null;
  date: Date;
  dueDate: Date | null; // Solo préstamos
  notes: string;
}

export const LOANS_PROJECT_LABEL = 'Préstamos';

const describe = (input: Pick<LoanInput, 'type' | 'lenderName'>) =>
  input.type === 'loan' ? buildLoanDescription(input.lenderName) : `Devolución a ${input.lenderName}`;

const pocketRepaymentContribution = (lenderName: string) => `Pagó la devolución a ${lenderName}`;

/**
 * Un integrante le devuelve la plata a quien prestó, de su propio bolsillo:
 * se guarda la devolución junto con un aporte suyo por el mismo monto.
 * La caja no cambia (sale la devolución, entra el aporte) y la deuda baja.
 */
export const createPocketRepayment = (input: LoanInput, payer: Actor, actor: Actor): Promise<string> => {
  const base = {
    amount: input.amount, projectId: null, categoryId: null, categoryName: 'N/A',
    registeredBy: actor.id, registeredByName: actor.name, date: input.date,
    notes: input.notes || undefined,
  };
  return addDirectPayment(
    {
      ...base,
      type: 'loan_repayment',
      project: LOANS_PROJECT_LABEL,
      userId: actor.id,
      description: describe(input),
      lenderName: input.lenderName,
      lenderUserId: input.lenderUserId,
    },
    {
      ...base,
      type: 'contribution',
      project: 'Aporte',
      userId: payer.id,
      description: pocketRepaymentContribution(input.lenderName),
    }
  );
};

// Préstamo recibido o devolución, sin relación con un gasto
export const createLoanMovement = (input: LoanInput, actor: Actor): Promise<string> =>
  addTransaction({
    amount: input.amount,
    project: LOANS_PROJECT_LABEL,
    type: input.type,
    projectId: null,
    categoryId: null,
    categoryName: 'N/A',
    userId: actor.id,
    registeredBy: actor.id,
    registeredByName: actor.name,
    description: describe(input),
    notes: input.notes || undefined,
    date: input.date,
    lenderName: input.lenderName,
    lenderUserId: input.lenderUserId,
    dueDate: input.type === 'loan' ? input.dueDate : null,
  });

export const updateLoanMovement = async (before: Transaction, input: LoanInput, actor: Actor): Promise<void> => {
  const description = describe(input);
  const batch = writeBatch(db);
  batch.update(doc(db, 'transactions', before.id), {
    amount: input.amount,
    date: input.date,
    description,
    notes: input.notes || deleteField(),
    lenderName: input.lenderName,
    lenderUserId: input.lenderUserId,
    dueDate: input.type === 'loan' && input.dueDate ? input.dueDate : deleteField(),
  });
  // Devolución pagada de bolsillo: el aporte vinculado cambia con ella
  if (before.type === 'loan_repayment' && before.linkedTransactionId && !before.forgiven) {
    batch.update(doc(db, 'transactions', before.linkedTransactionId), {
      amount: input.amount,
      date: input.date,
      description: pocketRepaymentContribution(input.lenderName),
      notes: input.notes || deleteField(),
    });
  }
  const changes: AuditChange[] = diffTransaction(before, {
    amount: input.amount, description, date: input.date, notes: input.notes, project: before.project,
    categoryName: before.categoryName, userId: before.userId,
  });
  if (before.lenderName !== input.lenderName) changes.push({ field: 'lenderName', from: before.lenderName ?? null, to: input.lenderName });
  const dueBefore = before.dueDate?.toISOString() ?? null;
  const dueAfter = input.type === 'loan' ? input.dueDate?.toISOString() ?? null : null;
  if (dueBefore !== dueAfter) changes.push({ field: 'loanDueDate', from: dueBefore, to: dueAfter });
  if (changes.length > 0) {
    addAuditEntry(batch, {
      action: 'update',
      entityType: 'transaction',
      entityId: before.id,
      summary: description,
      transactionType: before.type,
      amount: input.amount,
      changes,
      actorId: actor.id,
      actorName: actor.name,
    });
  }
  await commitBatch(batch);
};

/**
 * "No me devuelvan": lo pendiente deja de ser deuda y pasa a ser aporte de quien prestó.
 * Se guarda una devolución que no sale de la caja junto con un aporte por el mismo monto
 * (la caja no cambia). Si quien prestó no usa la app, el aporte queda como donación.
 */
export const forgiveLoanBalance = (
  lender: { name: string; userId: string | null },
  amount: number,
  actor: Actor
): Promise<string> => {
  const date = new Date();
  const base = {
    amount, projectId: null, categoryId: null, categoryName: 'N/A',
    registeredBy: actor.id, registeredByName: actor.name, date,
  };
  return addDirectPayment(
    {
      ...base,
      type: 'loan_repayment',
      project: LOANS_PROJECT_LABEL,
      userId: actor.id,
      description: `Saldo perdonado por ${lender.name}`,
      lenderName: lender.name,
      lenderUserId: lender.userId,
      forgiven: true,
    },
    {
      ...base,
      type: 'contribution',
      project: 'Aporte',
      userId: lender.userId ?? '',
      description: lender.userId ? `Préstamo perdonado por ${lender.name}` : `Donación de ${lender.name} (préstamo perdonado)`,
    }
  );
};
