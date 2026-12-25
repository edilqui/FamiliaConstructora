import { collection, doc, getDoc, getDocFromCache, serverTimestamp, deleteField, writeBatch, type WriteBatch, type DocumentData, type DocumentReference } from 'firebase/firestore';
import { db } from '../config/firebase';
import { commitBatch, setDoc } from './firestoreWrites';
import { Transaction, TransactionType } from '../types';
import { createNotification } from './notificationService';
import { deleteReceipt } from './receiptService';
import { addAuditEntry } from './auditService';
import { diffTransaction } from '../lib/audit';
import { isLoanType } from '../lib/loans';
import { toast } from '../store/useToastStore';

interface Actor {
  id: string;
  name: string;
}

interface AddTransactionParams {
  amount: number;
  project: string;
  type: TransactionType;
  projectId: string | null;
  categoryId: string | null; // null for contributions
  categoryName: string; // Nombre de la categoría
  userId: string; // Usuario que hace el aporte o gasto
  registeredBy: string; // Usuario que registra la transacción
  registeredByName: string; // Nombre del usuario que registra
  description: string; // Nombre corto de la transacción
  notes?: string; // Notas adicionales opcionales
  quantity?: number; // Cantidad de productos (opcional)
  unitPrice?: number; // Precio unitario (opcional)
  date?: Date; // Fecha opcional, si no se proporciona usa la fecha actual
  activityId?: string | null;
  activityName?: string | null;
  stageId?: string | null;
  stageName?: string | null;
  lenderName?: string;
  lenderUserId?: string | null;
  dueDate?: Date | null;
  forgiven?: boolean;
  workerId?: string; // Pago o adelanto a un trabajador
}

// Texto de avisos según el tipo de movimiento
const NOTIFY_TEXT: Record<TransactionType, { created: string; edited: string }> = {
  contribution: { created: 'registró un aporte', edited: 'editó un aporte' },
  expense: { created: 'registró un gasto', edited: 'editó un gasto' },
  loan: { created: 'registró un préstamo', edited: 'editó un préstamo' },
  loan_repayment: { created: 'registró una devolución de préstamo', edited: 'editó una devolución de préstamo' },
};
const NOTIFY_TYPE = { contribution: 'contribution_created', expense: 'expense_created', loan: 'loan_created', loan_repayment: 'loan_created' } as const;

const buildTransactionData = (params: AddTransactionParams) => {
  const { amount, project, type, projectId, categoryId, categoryName, userId, registeredBy, description, notes, quantity, unitPrice, date, activityId, activityName, stageId, stageName } = params;

  const data: any = {
    amount,
    project,
    type,
    projectId,
    categoryId,
    categoryName,
    userId,
    registeredBy,
    description,
    date: date || new Date(), // Usa la fecha proporcionada o la fecha actual
    createdAt: serverTimestamp(),
  };

  // Solo incluir notes si tiene valor
  if (notes) {
    data.notes = notes;
  }

  if (quantity !== undefined && quantity !== null) {
    data.quantity = quantity;
  }
  if (unitPrice !== undefined && unitPrice !== null) {
    data.unitPrice = unitPrice;
  }
  if (activityId) {
    data.activityId = activityId;
    data.activityName = activityName ?? null;
    data.stageId = stageId ?? null;
    data.stageName = stageName ?? null;
  }
  if (params.lenderName) {
    data.lenderName = params.lenderName;
    data.lenderUserId = params.lenderUserId ?? null;
  }
  if (params.dueDate) data.dueDate = params.dueDate;
  if (params.forgiven) data.forgiven = true;
  if (params.workerId) data.workerId = params.workerId;

  return data;
};

export interface PaymentPair {
  expense: AddTransactionParams;
  linked?: AddTransactionParams; // Aporte o préstamo que lo cubrió
}

const addPaymentToBatch = (batch: WriteBatch, { expense, linked }: PaymentPair): string => {
  const transactionsRef = collection(db, 'transactions');
  const expenseRef = doc(transactionsRef);
  if (linked) {
    const linkedRef = doc(transactionsRef);
    batch.set(expenseRef, { ...buildTransactionData(expense), linkedTransactionId: linkedRef.id });
    batch.set(linkedRef, { ...buildTransactionData(linked), linkedTransactionId: expenseRef.id });
  } else {
    batch.set(expenseRef, buildTransactionData(expense));
  }
  addAuditEntry(batch, {
    action: 'create',
    entityType: 'transaction',
    entityId: expenseRef.id,
    summary: expense.description,
    transactionType: expense.type,
    amount: expense.amount,
    ...(linked && {
      changes: linked.type === 'loan'
        ? [{ field: 'lenderName', from: null, to: linked.lenderName ?? null }]
        : [{ field: 'payerId', from: null, to: linked.userId }],
    }),
    actorId: expense.registeredBy,
    actorName: expense.registeredByName,
  });
  return expenseRef.id;
};

/** Varios pagos juntos: se guardan todos o ninguno, con un solo aviso */
export const addPayments = async (payments: PaymentPair[], message: string): Promise<void> => {
  if (payments.length === 0) return;
  const batch = writeBatch(db);
  const ids = payments.map((p) => addPaymentToBatch(batch, p));
  await commitBatch(batch);
  const first = payments[0].expense;
  try {
    await createNotification({
      type: NOTIFY_TYPE.expense,
      message,
      createdBy: first.registeredBy,
      createdByName: first.registeredByName,
      transactionId: ids[0],
      transactionDescription: payments.map((p) => p.expense.description).join(', '),
      amount: payments.reduce((s, p) => s + p.expense.amount, 0),
      projectName: first.project,
      excludeUserId: first.registeredBy,
    });
  } catch (notificationError) {
    console.error('Pagos guardados, pero falló la notificación:', notificationError);
  }
};

// Dos movimientos que van juntos (gasto + aporte de bolsillo, gasto + préstamo,
// devolución perdonada + aporte): se guardan vinculados, o no se guarda ninguno.
// Devuelve el id del primero (necesario para asociarle un recibo).
export const addDirectPayment = async (
  expense: AddTransactionParams,
  contribution: AddTransactionParams
): Promise<string> => {
  const batch = writeBatch(db);
  const expenseRef = { id: addPaymentToBatch(batch, { expense, linked: contribution }) };
  await commitBatch(batch);

  // Notificación secundaria: un solo aviso por el pago, no uno por cada documento
  try {
    await createNotification({
      type: NOTIFY_TYPE[expense.type],
      message: `${expense.registeredByName} ${NOTIFY_TEXT[expense.type].created}${isLoanType(expense.type) ? '' : ` en ${expense.project}`}`,
      createdBy: expense.registeredBy,
      createdByName: expense.registeredByName,
      transactionId: expenseRef.id,
      transactionDescription: expense.description,
      amount: expense.amount,
      projectName: expense.project,
      excludeUserId: expense.registeredBy,
    });
  } catch (notificationError) {
    console.error('Pago directo guardado, pero falló la notificación:', notificationError);
  }

  return expenseRef.id;
};

// Devuelve el id del documento creado (necesario para asociarle un recibo)
export const addTransaction = async (params: AddTransactionParams): Promise<string> => {
  const { amount, project, type, registeredBy, registeredByName, description } = params;

  try {
    const docRef = doc(collection(db, 'transactions'));
    const batch = writeBatch(db);
    batch.set(docRef, buildTransactionData(params));
    addAuditEntry(batch, {
      action: 'create',
      entityType: 'transaction',
      entityId: docRef.id,
      summary: description,
      transactionType: type,
      amount,
      actorId: registeredBy,
      actorName: registeredByName,
    });
    await commitBatch(batch);

    // La notificación es secundaria: si falla, la transacción YA se guardó y no
    // debe reportarse como error (el usuario reintentaría y duplicaría el movimiento).
    try {
      const notificationType = NOTIFY_TYPE[type];
      const actionText = NOTIFY_TEXT[type].created;
      const message = `${registeredByName} ${actionText}${isLoanType(type) ? '' : ` en ${project}`}`;

      await createNotification({
        type: notificationType,
        message,
        createdBy: registeredBy,
        createdByName: registeredByName,
        transactionId: docRef.id,
        transactionDescription: description,
        amount,
        projectName: project,
        excludeUserId: registeredBy // No notificar al usuario que creó la transacción
      });
    } catch (notificationError) {
      console.error('Transacción guardada, pero falló la notificación:', notificationError);
    }

    console.log('Transacción agregada exitosamente');
    return docRef.id;
  } catch (error) {
    console.error('Error al agregar transacción:', error);
    throw error;
  }
};

/** Marca (o desmarca) que una transacción tiene foto de recibo asociada */
export const setTransactionHasReceipt = async (id: string, hasReceipt: boolean, description: string, actor: Actor, type: TransactionType = 'expense'): Promise<void> => {
  const batch = writeBatch(db);
  batch.update(doc(db, 'transactions', id), {
    hasReceipt: hasReceipt ? true : deleteField(),
  });
  addAuditEntry(batch, {
    action: 'update',
    entityType: 'transaction',
    entityId: id,
    summary: description,
    transactionType: type,
    changes: [{ field: 'receipt', from: hasReceipt ? null : 'Con foto', to: hasReceipt ? 'Con foto' : null }],
    actorId: actor.id,
    actorName: actor.name,
  });
  await commitBatch(batch);
};

interface UpdateTransactionParams {
  id: string;
  amount: number;
  project: string;
  type: TransactionType;
  projectId: string | null;
  categoryId: string | null;
  categoryName: string;
  userId: string;
  updatedBy: string; // Usuario que actualiza
  updatedByName: string; // Nombre del usuario que actualiza
  description: string; // Nombre corto de la transacción
  notes?: string; // Notas adicionales opcionales
  quantity?: number | null; // Cantidad de productos (opcional, null para eliminar)
  unitPrice?: number | null; // Precio unitario (opcional, null para eliminar)
  date: Date;
  activityId?: string | null;
  activityName?: string | null;
  stageId?: string | null;
  stageName?: string | null;
  linkedContribution?: { id: string; description: string }; // Pago directo: aporte que debe seguir al gasto
  before: Transaction; // Estado previo, para el registro de cambios
}

export const updateTransaction = async (params: UpdateTransactionParams): Promise<void> => {
  const { id, amount, project, type, projectId, categoryId, categoryName, userId, updatedBy, updatedByName, description, notes, quantity, unitPrice, date, activityId, activityName, stageId, stageName, linkedContribution, before } = params;

  try {
    const transactionRef = doc(db, 'transactions', id);

    const data: any = {
      amount,
      project,
      type,
      projectId,
      categoryId,
      categoryName,
      userId,
      description,
      date,
      // Los formularios siempre envían las notas: vacío significa que se borraron
      notes: notes || deleteField(),
    };

    // Manejar quantity y unitPrice:
    // - Si tienen valor, guardarlos
    // - Si son null (modo simple), eliminarlos del documento
    // - Si son undefined, no hacer nada (mantener valor existente)
    if (quantity !== undefined) {
      data.quantity = quantity !== null ? quantity : deleteField();
    }
    if (unitPrice !== undefined) {
      data.unitPrice = unitPrice !== null ? unitPrice : deleteField();
    }

    // Guardar o limpiar campos de actividad de obra
    data.activityId   = activityId   || deleteField();
    data.activityName = activityName || deleteField();
    data.stageId      = stageId      || deleteField();
    data.stageName    = stageName    || deleteField();

    const batch = writeBatch(db);
    batch.update(transactionRef, data);
    if (linkedContribution) {
      batch.update(doc(db, 'transactions', linkedContribution.id), {
        amount,
        date,
        description: linkedContribution.description,
        notes: notes || deleteField(),
      });
    }
    const changes = diffTransaction(before, {
      amount, description, date, notes, project, categoryName, userId,
      // undefined = el campo no se tocó (ver arriba)
      quantity: quantity === undefined ? before.quantity : quantity,
      unitPrice: unitPrice === undefined ? before.unitPrice : unitPrice,
      stageName, activityName,
    });
    if (changes.length > 0) {
      addAuditEntry(batch, {
        action: 'update',
        entityType: 'transaction',
        entityId: id,
        summary: description,
        transactionType: type,
        amount,
        changes,
        actorId: updatedBy,
        actorName: updatedByName,
      });
    }
    await commitBatch(batch);

    // Notificación secundaria: no debe convertir una edición exitosa en "error"
    try {
      const actionText = NOTIFY_TEXT[type].edited;
      const message = `${updatedByName} ${actionText} en ${project}`;

      await createNotification({
        type: 'transaction_edited',
        message,
        createdBy: updatedBy,
        createdByName: updatedByName,
        transactionId: id,
        transactionDescription: description,
        amount,
        projectName: project,
        excludeUserId: updatedBy
      });
    } catch (notificationError) {
      console.error('Transacción actualizada, pero falló la notificación:', notificationError);
    }

    console.log('Transacción actualizada exitosamente');
  } catch (error) {
    console.error('Error al actualizar transacción:', error);
    throw error;
  }
};

// Cada movimiento usa 2 escrituras (cambio + registro); Firestore limita los lotes
const BULK_CHUNK_SIZE = 200;

const applyBulkUpdate = async (
  transactions: Transaction[],
  updates: Record<string, any>,
  auditedValues: Record<string, string | null>,
  actor: Actor
): Promise<void> => {
  for (let i = 0; i < transactions.length; i += BULK_CHUNK_SIZE) {
    const batch = writeBatch(db);
    transactions.slice(i, i + BULK_CHUNK_SIZE).forEach((t) => {
      batch.update(doc(db, 'transactions', t.id), updates);
      const changes = diffTransaction(t, { ...t, ...auditedValues });
      if (changes.length > 0) {
        addAuditEntry(batch, {
          action: 'update',
          entityType: 'transaction',
          entityId: t.id,
          summary: t.description,
          transactionType: t.type,
          amount: t.amount,
          changes,
          actorId: actor.id,
          actorName: actor.name,
        });
      }
    });
    await commitBatch(batch);
  }
};

export const bulkUpdateTransactions = (
  transactions: Transaction[],
  updates: Record<string, string>,
  actor: Actor
): Promise<void> => applyBulkUpdate(transactions, updates, updates, actor);

export const bulkClearActivityFromTransactions = (transactions: Transaction[], actor: Actor): Promise<void> =>
  applyBulkUpdate(
    transactions,
    {
      stageId: deleteField(),
      stageName: deleteField(),
      activityId: deleteField(),
      activityName: deleteField(),
    },
    { stageName: null, activityName: null },
    actor
  );

// Lo eliminado tal como estaba guardado, para poder deshacer sin perder nada
export interface DeletedTransaction {
  transactions: { id: string; data: DocumentData }[]; // El movimiento y, si tenía, su vinculado
  receipts: { id: string; data: DocumentData }[];
  description: string;
  projectName: string;
}

const RECEIPT_READ_LIMIT_MS = 5000;

const readStored = async (ref: DocumentReference): Promise<DocumentData | null> => {
  // 'estimate': un movimiento recién creado sin internet aún no tiene la hora del servidor
  const options = { serverTimestamps: 'estimate' } as const;
  try {
    return (await getDocFromCache(ref)).data(options) ?? null;
  } catch {
    return (await getDoc(ref)).data(options) ?? null;
  }
};

interface DeleteTransactionParams {
  id: string;
  deletedBy: string; // Usuario que elimina
  deletedByName: string; // Nombre del usuario que elimina
  description: string; // Descripción de la transacción eliminada
  projectName: string; // Nombre del proyecto
  linkedTransactionId?: string; // Pago directo: la otra mitad se elimina junto con esta
  before: Transaction; // Lo que se elimina, para que quede en el registro de cambios
}

export const deleteTransaction = async (params: DeleteTransactionParams): Promise<DeletedTransaction> => {
  const { id, deletedBy, deletedByName, description, projectName, linkedTransactionId, before } = params;

  try {
    const transactionRef = doc(db, 'transactions', id);
    const deleted: DeletedTransaction = { transactions: [], receipts: [], description, projectName };
    for (const storedId of linkedTransactionId ? [id, linkedTransactionId] : [id]) {
      const data = await readStored(doc(db, 'transactions', storedId));
      if (data) deleted.transactions.push({ id: storedId, data });
    }

    const batch = writeBatch(db);
    batch.delete(transactionRef);
    if (linkedTransactionId) {
      batch.delete(doc(db, 'transactions', linkedTransactionId));
    }
    addAuditEntry(batch, {
      action: 'delete',
      entityType: 'transaction',
      entityId: id,
      summary: description,
      transactionType: before.type,
      amount: before.amount,
      changes: diffTransaction(before, {}),
      actorId: deletedBy,
      actorName: deletedByName,
    });
    await commitBatch(batch);

    // Borrar las fotos asociadas. Si una no se pudo leer (sin internet), se deja guardada:
    // así "Deshacer" la recupera igual, porque el movimiento vuelve con el mismo id
    for (const { id: storedId, data } of deleted.transactions) {
      if (!data.hasReceipt) continue;
      try {
        const receipt = await Promise.race([
          readStored(doc(db, 'receipts', storedId)),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), RECEIPT_READ_LIMIT_MS)),
        ]);
        if (!receipt) continue;
        await deleteReceipt(storedId);
        deleted.receipts.push({ id: storedId, data: receipt });
      } catch (receiptError) {
        console.error('Transacción eliminada, pero falló el borrado del recibo:', receiptError);
      }
    }

    // Notificación secundaria: no debe convertir una eliminación exitosa en "error"
    try {
      const message = `${deletedByName} eliminó una transacción en ${projectName}`;

      await createNotification({
        type: 'transaction_deleted',
        message,
        createdBy: deletedBy,
        createdByName: deletedByName,
        transactionDescription: description,
        projectName,
        excludeUserId: deletedBy
      });
    } catch (notificationError) {
      console.error('Transacción eliminada, pero falló la notificación:', notificationError);
    }

    return deleted;
  } catch (error) {
    console.error('Error al eliminar transacción:', error);
    throw error;
  }
};

/**
 * Deshace una eliminación: vuelve con el mismo id, su vinculado, su foto y sus datos
 * originales, así las cuentas por pagar que apuntaban a este gasto siguen conectadas.
 */
export const restoreTransaction = async (deleted: DeletedTransaction, actor: Actor): Promise<void> => {
  const [main] = deleted.transactions;
  if (!main) throw new Error('No hay datos para restaurar');

  const batch = writeBatch(db);
  deleted.transactions.forEach(({ id, data }) => batch.set(doc(db, 'transactions', id), data));
  addAuditEntry(batch, {
    action: 'create',
    entityType: 'transaction',
    entityId: main.id,
    summary: `${deleted.description} (restaurado)`,
    transactionType: main.data.type,
    amount: main.data.amount,
    actorId: actor.id,
    actorName: actor.name,
  });
  await commitBatch(batch);

  // Secundario: el movimiento ya volvió
  try {
    for (const { id, data } of deleted.receipts) await setDoc(doc(db, 'receipts', id), data);
  } catch (receiptError) {
    console.error('Transacción restaurada, pero falló la foto:', receiptError);
    toast('El movimiento volvió, pero la foto no se pudo recuperar', { type: 'error' });
  }
  try {
    await createNotification({
      type: NOTIFY_TYPE[main.data.type as TransactionType],
      message: `${actor.name} restauró una transacción en ${deleted.projectName}`,
      createdBy: actor.id,
      createdByName: actor.name,
      transactionId: main.id,
      transactionDescription: deleted.description,
      amount: main.data.amount,
      projectName: deleted.projectName,
      excludeUserId: actor.id,
    });
  } catch (notificationError) {
    console.error('Transacción restaurada, pero falló la notificación:', notificationError);
  }
};
