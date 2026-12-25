import { collection, doc, onSnapshot, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../config/firebase';
import { commitBatch } from './firestoreWrites';
import { addAuditEntry } from './auditService';
import { addDirectPayment, addPayments, addTransaction, type PaymentPair } from './transactionService';
import { buildDirectPaymentDescription } from '../lib/directPayments';
import { buildLoanDescription } from '../lib/loans';
import { formatCurrency } from '../lib/utils';
import { applyRateChange, dayTotal, rateOn, workDayId } from '../lib/workers';
import type { AuditChange, WorkDay, WorkDayStatus, Worker, WorkerKind } from '../types';

const WORKERS = 'workers';
const WORK_DAYS = 'workDays';

interface Actor {
  id: string;
  name: string;
}

const subscribe = <T>(name: string, callback: (items: T[]) => void, onError: () => void) =>
  onSnapshot(
    collection(db, name),
    { includeMetadataChanges: true },
    (snapshot) => {
      // Con la caché vacía la primera respuesta llega sin datos: no significa que no haya
      if (snapshot.empty && snapshot.metadata.fromCache) return;
      callback(snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as T));
    },
    (error) => {
      console.error(`Error al cargar ${name}:`, error);
      onError();
    },
  );

export const subscribeWorkers = (callback: (workers: Worker[]) => void, onError: () => void) =>
  subscribe<Worker>(WORKERS, callback, onError);

export const subscribeWorkDays = (callback: (days: WorkDay[]) => void, onError: () => void) =>
  subscribe<WorkDay>(WORK_DAYS, callback, onError);

export interface WorkerInput {
  name: string;
  kind: WorkerKind;
  userId: string | null; // Solo si su trabajo cuenta como aporte
  allowsExtras: boolean;
  rate: number;
  rateFrom: string; // 'yyyy-MM-dd' desde cuándo rige el valor del día
}

export const createWorker = async (input: WorkerInput, actor: Actor): Promise<void> => {
  const ref = doc(collection(db, WORKERS));
  const batch = writeBatch(db);
  batch.set(ref, {
    name: input.name,
    kind: input.kind,
    userId: input.userId,
    allowsExtras: input.allowsExtras,
    rates: [{ from: input.rateFrom, amount: input.rate }],
    startDate: input.rateFrom,
    active: true,
    createdBy: actor.id,
    createdAt: serverTimestamp(),
  });
  addAuditEntry(batch, {
    action: 'create', entityType: 'worker', entityId: ref.id, summary: input.name,
    changes: [{ field: 'dailyRate', from: null, to: input.rate }],
    actorId: actor.id, actorName: actor.name,
  });
  await commitBatch(batch);
};

const KIND_LABEL: Record<WorkerKind, string> = { paid: 'Se le paga', contribution: 'Su trabajo es aporte' };

/**
 * El nuevo valor del día rige desde `rateFrom`: los días anteriores no cambian, y los ya
 * anotados desde esa fecha se corrigen (menos los que tenían un valor puesto a mano).
 */
export const updateWorker = async (before: Worker, input: WorkerInput, workDays: WorkDay[], actor: Actor): Promise<void> => {
  const batch = writeBatch(db);
  const changes: AuditChange[] = [];
  const oldRate = rateOn(before.rates, input.rateFrom);
  const rateChanged = oldRate !== input.rate;
  if (before.name !== input.name) changes.push({ field: 'name', from: before.name, to: input.name });
  if (rateChanged) changes.push({ field: 'dailyRate', from: oldRate, to: input.rate });
  if (before.kind !== input.kind) changes.push({ field: 'workerKind', from: KIND_LABEL[before.kind], to: KIND_LABEL[input.kind] });
  if (before.allowsExtras !== input.allowsExtras) {
    changes.push({ field: 'allowsExtras', from: before.allowsExtras ? 'Sí' : 'No', to: input.allowsExtras ? 'Sí' : 'No' });
  }

  const rates = rateChanged ? applyRateChange(before.rates, input.rateFrom, input.rate) : before.rates;
  batch.update(doc(db, WORKERS, before.id), {
    name: input.name, kind: input.kind, userId: input.userId, allowsExtras: input.allowsExtras, rates,
  });
  if (rateChanged) {
    for (const day of workDays) {
      if (day.workerId !== before.id || day.date < input.rateFrom) continue;
      const share = day.status === 'full' ? 1 : day.status === 'half' ? 0.5 : 0;
      if (share === 0 || day.amount !== rateOn(before.rates, day.date) * share) continue;
      batch.update(doc(db, WORK_DAYS, day.id), { amount: input.rate * share });
    }
  }
  if (changes.length > 0) {
    addAuditEntry(batch, {
      action: 'update', entityType: 'worker', entityId: before.id, summary: input.name, changes,
      actorId: actor.id, actorName: actor.name,
    });
  }
  await commitBatch(batch);
};

/** Al volver a trabajar, los días en que no estuvo no quedan "sin anotar" */
export const setWorkerActive = async (worker: Worker, active: boolean, today: string, actor: Actor): Promise<void> => {
  const batch = writeBatch(db);
  batch.update(doc(db, WORKERS, worker.id), active ? { active, startDate: today } : { active });
  addAuditEntry(batch, {
    action: 'update', entityType: 'worker', entityId: worker.id, summary: worker.name,
    changes: [{ field: 'workerActive', from: worker.active ? 'Trabaja' : 'Ya no trabaja', to: active ? 'Trabaja' : 'Ya no trabaja' }],
    actorId: actor.id, actorName: actor.name,
  });
  await commitBatch(batch);
};

/** Solo para quien se agregó por error: con días o pagos se usa "Ya no trabaja" */
export const deleteWorker = async (worker: Worker, actor: Actor): Promise<void> => {
  const batch = writeBatch(db);
  batch.delete(doc(db, WORKERS, worker.id));
  addAuditEntry(batch, {
    action: 'delete', entityType: 'worker', entityId: worker.id, summary: worker.name,
    actorId: actor.id, actorName: actor.name,
  });
  await commitBatch(batch);
};

export type WorkDayDraft = Omit<WorkDay, 'id' | 'workerId' | 'date'>;

const STATUS_LABEL: Record<WorkDayStatus, string> = { full: 'Vino', half: 'Medio día', absent: 'No vino', undated: 'Sin fecha exacta' };

const describeDay = (day: WorkDayDraft | null | undefined): string | null => {
  if (!day) return null;
  if (day.status === 'absent') return day.note ? `No vino (${day.note})` : 'No vino';
  return `${STATUS_LABEL[day.status]} ${formatCurrency(dayTotal(day))}${day.extra > 0 ? ` con extra${day.extraReason ? ` de ${day.extraReason}` : ''}` : ''}`;
};

/** Guarda lo anotado de un día. `after: null` lo deja sin anotar. */
export const saveAttendance = async (
  date: string,
  entries: { worker: Worker; before?: WorkDay; after: WorkDayDraft | null }[],
  actor: Actor,
): Promise<void> => {
  if (entries.length === 0) return;
  const batch = writeBatch(db);
  for (const { worker, after } of entries) {
    const ref = doc(db, WORK_DAYS, workDayId(worker.id, date));
    if (after) batch.set(ref, { ...after, workerId: worker.id, date, updatedBy: actor.id, updatedAt: serverTimestamp() });
    else batch.delete(ref);
  }
  addAuditEntry(batch, {
    action: 'update', entityType: 'workday', entityId: date,
    summary: `Día ${date.split('-').reverse().join('/')}`,
    changes: entries.map(({ worker, before, after }) => ({
      field: worker.name, from: describeDay(before) ?? 'Sin anotar', to: describeDay(after) ?? 'Sin anotar',
    })),
    actorId: actor.id, actorName: actor.name,
  });
  await commitBatch(batch);
};

/** Varios días de una sola persona, todos juntos o ninguno */
export const saveWorkerDays = async (
  worker: Worker, entries: { date: string; before?: WorkDay; after: WorkDayDraft | null }[], actor: Actor,
): Promise<void> => {
  if (entries.length === 0) return;
  const batch = writeBatch(db);
  for (const { date, after } of entries) {
    const ref = doc(db, WORK_DAYS, workDayId(worker.id, date));
    if (after) batch.set(ref, { ...after, workerId: worker.id, date, updatedBy: actor.id, updatedAt: serverTimestamp() });
    else batch.delete(ref);
  }
  addAuditEntry(batch, {
    action: 'update', entityType: 'workday', entityId: worker.id,
    summary: `${worker.name}: ${entries.length} ${entries.length === 1 ? 'día' : 'días'}`,
    changes: entries.map(({ date, before, after }) => ({
      field: date.split('-').reverse().join('/'), from: describeDay(before) ?? 'Sin anotar', to: describeDay(after) ?? 'Sin anotar',
    })),
    actorId: actor.id, actorName: actor.name,
  });
  await commitBatch(batch);
};

/** Días que se deben pero no se recuerda cuáles fueron */
export const addUndatedDays = async (
  worker: Worker, input: { count: number; amount: number; date: string; note: string }, actor: Actor,
): Promise<void> => {
  const ref = doc(collection(db, WORK_DAYS));
  const batch = writeBatch(db);
  batch.set(ref, {
    workerId: worker.id, date: input.date, status: 'undated', count: input.count, amount: input.amount, extra: 0,
    extraReason: '', note: input.note, projectId: null, updatedBy: actor.id, updatedAt: serverTimestamp(),
  });
  addAuditEntry(batch, {
    action: 'create', entityType: 'workday', entityId: ref.id, amount: input.amount,
    summary: `${worker.name}: ${input.count} ${input.count === 1 ? 'día' : 'días'} sin fecha exacta`,
    actorId: actor.id, actorName: actor.name,
  });
  await commitBatch(batch);
};

export const deleteUndatedDays = async (worker: Worker, day: WorkDay, actor: Actor): Promise<void> => {
  const batch = writeBatch(db);
  batch.delete(doc(db, WORK_DAYS, day.id));
  addAuditEntry(batch, {
    action: 'delete', entityType: 'workday', entityId: day.id, amount: day.amount,
    summary: `${worker.name}: ${day.count ?? 0} días sin fecha exacta`,
    actorId: actor.id, actorName: actor.name,
  });
  await commitBatch(batch);
};

export type PaymentSource =
  | { kind: 'box' }
  | { kind: 'pocket'; payer: Actor } // Queda también como aporte de quien pagó
  | { kind: 'loan'; lenderName: string; lenderUserId: string | null }; // Y como deuda del grupo

export interface WorkerPaymentInput {
  worker: Worker;
  amount: number;
  description: string;
  notes: string;
  date: Date;
  source: PaymentSource;
  category: { id: string; name: string };
  project: { id: string; name: string };
  stageId?: string | null;
  stageName?: string | null;
  activityId?: string | null;
  activityName?: string | null;
}

const paymentPair = (input: WorkerPaymentInput, actor: Actor): PaymentPair => {
  const { worker, source } = input;
  const base = {
    amount: input.amount, registeredBy: actor.id, registeredByName: actor.name,
    date: input.date, notes: input.notes || undefined,
  };
  const expense = {
    ...base,
    type: 'expense' as const,
    project: input.project.name, projectId: input.project.id,
    categoryId: input.category.id, categoryName: input.category.name,
    userId: actor.id, description: input.description, workerId: worker.id,
    stageId: input.stageId, stageName: input.stageName,
    activityId: input.activityId, activityName: input.activityName,
  };
  if (source.kind === 'box') return { expense };
  const other = { ...base, projectId: null, categoryId: null, categoryName: 'N/A' };
  if (source.kind === 'pocket') {
    return { expense, linked: {
      ...other, type: 'contribution', project: 'Aporte', userId: source.payer.id,
      description: buildDirectPaymentDescription(source.payer.name, input.description),
    } };
  }
  return { expense, linked: {
    ...other, type: 'loan', project: 'Préstamos', userId: actor.id,
    description: buildLoanDescription(source.lenderName, input.description),
    lenderName: source.lenderName, lenderUserId: source.lenderUserId,
  } };
};

/** Pago o adelanto: siempre es un gasto de la obra, y el saldo del trabajador lo descuenta */
export const payWorker = (input: WorkerPaymentInput, actor: Actor): Promise<string> => {
  const { expense, linked } = paymentPair(input, actor);
  return linked ? addDirectPayment(expense, linked) : addTransaction(expense);
};

/** La semana de todos de una vez: se guardan todos los pagos o ninguno */
export const payCrew = (inputs: WorkerPaymentInput[], actor: Actor): Promise<void> =>
  addPayments(
    inputs.map((input) => paymentPair(input, actor)),
    `${actor.name} registró los jornales de ${inputs.map((i) => i.worker.name).join(', ')}`,
  );
