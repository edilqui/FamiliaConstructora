import { useEffect, useMemo, useState } from 'react';
import { X, Pencil, Copy, History, ArrowLeft, ArrowDownCircle, Wallet, ChevronRight, HandCoins, Undo2, ExternalLink, Link2 } from 'lucide-react';
import { cashEffect } from '../lib/loans';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { getReceipt } from '../services/receiptService';
import { cn, formatCurrency } from '../lib/utils';
import { useModalHistory } from '../hooks/useModalHistory';
import type { Transaction, User } from '../types';

// Mismo nombre sin importar mayúsculas, tildes ni espacios de más
export const normalizeDescription = (text: string) =>
  text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

interface TransactionDetailProps {
  transaction: Transaction;
  transactions: Transaction[];
  users: User[];
  boxAfter?: number; // Saldo de caja tras el movimiento
  editHint?: string; // Si existe, Editar queda deshabilitado con esta explicación
  duplicateHint?: string; // Igual para Duplicar
  onClose: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onOpen: (id: string) => void; // Abrir otro movimiento desde "similares"
}

// Resumen de solo lectura de un movimiento: tocarlo ya no abre directo la edición
export default function TransactionDetail({
  transaction: t, transactions, users, boxAfter, editHint, duplicateHint, onClose, onEdit, onDuplicate, onOpen,
}: TransactionDetailProps) {
  const [view, setView] = useState<'summary' | 'similar'>('summary');
  useModalHistory(true, onClose);
  useModalHistory(view === 'similar', () => setView('summary'));
  useEffect(() => setView('summary'), [t.id]);

  const [receipt, setReceipt] = useState<string | null>(null);
  useEffect(() => {
    setReceipt(null);
    if (!t.hasReceipt) return;
    getReceipt(t.id).then(setReceipt).catch(() => setReceipt(null));
  }, [t.id, t.hasReceipt]);

  const isExpense = t.type === 'expense';
  const isLoan = t.type === 'loan' || t.type === 'loan_repayment';
  const sign = cashEffect(t) < 0 ? '-' : '+';
  const userName = (id?: string) => users.find((u) => u.id === id)?.name;
  const linked = t.linkedTransactionId ? transactions.find((x) => x.id === t.linkedTransactionId) : undefined;
  const directPayer = isExpense && linked?.type === 'contribution' ? userName(linked.userId) : undefined;
  const paidWithLoan = isExpense && linked?.type === 'loan' ? linked.lenderName : undefined;
  // Aporte que viene de otro movimiento (gasto de bolsillo, devolución de bolsillo o préstamo
  // perdonado): se cambia o elimina desde ese movimiento, que es lo que abre "Editar"
  const linkedSource = t.type === 'contribution' && (linked?.type === 'expense' || linked?.type === 'loan_repayment') ? linked : undefined;
  const editLabel = !linkedSource ? 'Editar'
    : linkedSource.type === 'expense' ? 'Abrir el gasto vinculado'
    : linkedSource.forgiven ? 'Abrir el préstamo' : 'Abrir la devolución';
  const repaymentPayer = t.type === 'loan_repayment' && !t.forgiven && linked?.type === 'contribution' ? userName(linked.userId) : undefined;
  const title = t.type === 'expense' ? 'Detalle del gasto'
    : t.type === 'loan' ? 'Detalle del préstamo'
    : t.type === 'loan_repayment' ? (t.forgiven ? 'Saldo perdonado' : 'Detalle de la devolución')
    : 'Detalle del aporte';

  // Movimientos relacionados: mismo tipo y mismo nombre
  const similar = useMemo(() => {
    const key = normalizeDescription(t.description);
    return transactions
      .filter((x) => x.type === t.type && normalizeDescription(x.description) === key)
      .sort((a, b) => b.date.getTime() - a.date.getTime());
  }, [transactions, t.type, t.description]);
  const similarTotal = similar.reduce((s, x) => s + x.amount, 0);
  const hasSimilar = similar.length > 1;

  const rows: { label: string; value: string }[] = [
    { label: 'Fecha', value: format(t.date, "EEEE d MMM yyyy • HH:mm", { locale: es }) },
    ...(t.type === 'contribution' ? [{ label: 'Aportado por', value: userName(t.userId) ?? (t.description || '—') }] : []),
    ...(t.type === 'loan' ? [{ label: 'Prestó', value: t.lenderName ?? '—' }] : []),
    ...(t.type === 'loan_repayment' ? [{ label: t.forgiven ? 'Perdonó' : 'Se devolvió a', value: t.lenderName ?? '—' }] : []),
    ...(repaymentPayer ? [{ label: 'La pagó (de su bolsillo)', value: repaymentPayer }] : []),
    ...(t.type === 'loan' && t.dueDate ? [{ label: 'Devolver antes de', value: format(t.dueDate, 'd MMM yyyy', { locale: es }) }] : []),
    ...(t.type === 'loan' && linked?.type === 'expense' ? [{ label: 'Pagó el gasto', value: linked.description }] : []),
    ...(isExpense ? [{ label: 'Proyecto', value: t.project }] : []),
    ...(isExpense && t.categoryName && t.categoryName !== 'N/A' ? [{ label: 'Categoría', value: t.categoryName }] : []),
    ...(t.activityName ? [{ label: 'Actividad', value: t.stageName ? `${t.stageName} › ${t.activityName}` : t.activityName }] : []),
    ...(t.quantity && t.unitPrice ? [{ label: 'Detalle', value: `${t.quantity} × ${formatCurrency(t.unitPrice)}` }] : []),
    ...(directPayer ? [{ label: 'Pagado por', value: `${directPayer} (de su bolsillo)` }] : []),
    ...(paidWithLoan ? [{ label: 'Pagado con', value: `Préstamo de ${paidWithLoan}` }] : []),
    ...(boxAfter !== undefined ? [{ label: 'Caja después', value: formatCurrency(boxAfter) }] : []),
    ...(userName(t.registeredBy) ? [{ label: 'Registrado por', value: userName(t.registeredBy)! }] : []),
  ];

  return (
    <div role="dialog" aria-modal="true" aria-label="Detalle del movimiento" className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-in fade-in" onClick={onClose} />
      <div className="relative bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[95dvh] overflow-y-auto animate-in slide-in-from-bottom-10 sm:zoom-in-95 duration-300">
        <div className="w-12 h-1.5 bg-gray-200 rounded-full mx-auto mt-3 mb-1 sm:hidden" />

        {/* Encabezado */}
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm px-4 py-3 border-b border-gray-100 flex items-center gap-2">
          {view === 'similar' ? (
            <button onClick={() => setView('summary')} aria-label="Volver al resumen" className="p-2.5 -ml-1 hover:bg-gray-100 rounded-full transition-colors">
              <ArrowLeft className="w-5 h-5 text-gray-600" />
            </button>
          ) : (
            <div className={cn('p-2 rounded-full', isExpense ? 'bg-red-50 text-red-500' : isLoan ? 'bg-indigo-50 text-indigo-600' : 'bg-emerald-100 text-emerald-600')}>
              {isExpense ? <ArrowDownCircle className="w-5 h-5" />
                : t.type === 'loan' ? <HandCoins className="w-5 h-5" />
                : t.type === 'loan_repayment' ? <Undo2 className="w-5 h-5" />
                : <Wallet className="w-5 h-5" />}
            </div>
          )}
          <h2 className="flex-1 min-w-0 text-lg font-bold text-gray-900 truncate">
            {view === 'similar' ? 'Movimientos similares' : title}
          </h2>
          <button onClick={onClose} aria-label="Cerrar detalle" className="p-2.5 bg-gray-100 hover:bg-gray-200 rounded-full transition-colors">
            <X className="w-5 h-5 text-gray-600" />
          </button>
        </div>

        {view === 'summary' ? (
          <div className="p-5 space-y-5 pb-[calc(1.25rem_+_env(safe-area-inset-bottom))]">
            <div>
              <p className={cn('text-3xl font-bold tabular-nums', isLoan ? 'text-indigo-700' : isExpense ? 'text-gray-900' : 'text-emerald-600')}>
                {sign}{formatCurrency(t.amount)}
              </p>
              {isLoan && (
                <p className="text-xs text-indigo-700 mt-1">
                  {t.type === 'loan' ? 'Deuda del grupo: no es aporte de nadie.'
                    : t.forgiven ? 'No salió de la caja: el saldo pasó a ser aporte de quien prestó.'
                    : repaymentPayer ? `No salió de la caja: la pagó ${repaymentPayer} y quedó como aporte suyo.`
                    : 'Salió de la caja: no es gasto de la obra.'}
                </p>
              )}
              <p className="text-base font-semibold text-gray-800 mt-1 break-words">{t.description}</p>
            </div>

            {linkedSource && (
              <div className="text-xs text-blue-800 bg-blue-50/70 border border-blue-100 rounded-xl p-3 leading-relaxed flex gap-2.5">
                <Link2 className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
                {linkedSource.type === 'expense' ? (
                  <p>
                    Es un <strong>pago de bolsillo</strong>: viene del gasto <strong>{linkedSource.description}</strong>
                    {' '}({formatCurrency(linkedSource.amount)}, {format(linkedSource.date, 'd MMM yyyy', { locale: es })}).
                    Para cambiarlo o eliminarlo, abre ese gasto: lo que cambies ahí se aplica también a este aporte.
                  </p>
                ) : linkedSource.forgiven ? (
                  <p>
                    Este aporte viene de un <strong>préstamo perdonado</strong>{linkedSource.lenderName ? <> por <strong>{linkedSource.lenderName}</strong></> : null}.
                    Para deshacerlo, abre el préstamo.
                  </p>
                ) : (
                  <p>
                    Es un <strong>pago de bolsillo</strong>: pagó la devolución a <strong>{linkedSource.lenderName}</strong>
                    {' '}({format(linkedSource.date, 'd MMM yyyy', { locale: es })}).
                    Para cambiarlo o eliminarlo, abre esa devolución.
                  </p>
                )}
              </div>
            )}

            <dl className="divide-y divide-gray-100 border-y border-gray-100 text-sm">
              {rows.map((row) => (
                <div key={row.label} className="flex justify-between gap-4 py-2.5">
                  <dt className="text-gray-500 flex-shrink-0">{row.label}</dt>
                  <dd className="font-medium text-gray-900 text-right min-w-0 break-words first-letter:uppercase">{row.value}</dd>
                </div>
              ))}
              {t.notes && (
                <div className="py-2.5">
                  <dt className="text-gray-500 mb-1">Notas</dt>
                  <dd className="text-gray-900 whitespace-pre-wrap break-words">{t.notes}</dd>
                </div>
              )}
            </dl>

            {receipt && (
              <img src={receipt} alt="Recibo del movimiento" className="w-full max-h-72 object-contain bg-gray-900/5 rounded-xl border border-gray-200" />
            )}

            {/* Acciones: Editar es la principal */}
            <div className="space-y-2">
              <button
                onClick={onEdit}
                disabled={!!editHint}
                className="w-full min-h-[52px] py-3.5 bg-blue-600 text-white rounded-xl font-bold shadow-lg shadow-blue-200 active:scale-[0.98] transition-all disabled:opacity-40 disabled:shadow-none flex items-center justify-center gap-2"
              >
                {linkedSource ? <ExternalLink className="w-5 h-5" /> : <Pencil className="w-5 h-5" />} {editLabel}
              </button>
              {editHint && <p className="text-xs text-gray-500 text-center">{editHint}</p>}

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={onDuplicate}
                  disabled={!!duplicateHint}
                  className="min-h-11 py-3 bg-gray-100 text-gray-700 rounded-xl text-sm font-semibold hover:bg-gray-200 transition-colors disabled:opacity-40 flex items-center justify-center gap-2"
                >
                  <Copy className="w-4 h-4" /> Duplicar
                </button>
                <button
                  onClick={() => setView('similar')}
                  disabled={!hasSimilar}
                  className="min-h-11 py-3 bg-gray-100 text-gray-700 rounded-xl text-sm font-semibold hover:bg-gray-200 transition-colors disabled:opacity-40 flex items-center justify-center gap-2"
                >
                  <History className="w-4 h-4" /> {hasSimilar ? `Similares (${similar.length})` : 'Sin similares'}
                </button>
              </div>
              {duplicateHint
                ? <p className="text-xs text-gray-500 text-center">{duplicateHint}</p>
                : <p className="text-xs text-gray-400 text-center">Duplicar crea uno nuevo con la fecha de hoy</p>}
            </div>
          </div>
        ) : (
          <div className="p-4 space-y-4 pb-[calc(1rem_+_env(safe-area-inset-bottom))]">
            <div>
              <p className="text-sm font-semibold text-gray-800 break-words">"{t.description}"</p>
              <div className="grid grid-cols-3 gap-2 mt-3">
                {[
                  { label: 'Veces', value: String(similar.length) },
                  { label: 'Total', value: formatCurrency(similarTotal) },
                  { label: 'Promedio', value: formatCurrency(similarTotal / similar.length) },
                ].map((stat) => (
                  <div key={stat.label} className="bg-gray-50 rounded-xl p-2.5 min-w-0">
                    <p className="text-xs text-gray-500">{stat.label}</p>
                    <p className="text-sm font-bold text-gray-900 tabular-nums truncate">{stat.value}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="border border-gray-100 rounded-2xl overflow-hidden divide-y divide-gray-50">
              {similar.map((x) => {
                const current = x.id === t.id;
                return (
                  <button
                    key={x.id}
                    onClick={() => (current ? setView('summary') : onOpen(x.id))}
                    className={cn('w-full p-3 flex items-center gap-3 text-left transition-colors', current ? 'bg-blue-50' : 'hover:bg-gray-50 active:bg-gray-100')}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900">
                        {format(x.date, "d MMM yyyy", { locale: es })}
                        {current && <span className="ml-1.5 text-xs font-semibold text-blue-600">· este</span>}
                      </p>
                      <p className="text-xs text-gray-500 truncate">
                        {[
                          isExpense ? x.project : isLoan ? x.lenderName : userName(x.userId),
                          x.quantity && x.unitPrice ? `${x.quantity} × ${formatCurrency(x.unitPrice)}` : null,
                        ].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <span className={cn('text-sm font-bold tabular-nums flex-shrink-0', isLoan ? 'text-indigo-700' : isExpense ? 'text-gray-900' : 'text-emerald-600')}>
                      {sign}{formatCurrency(x.amount)}
                    </span>
                    {!current && <ChevronRight className="w-4 h-4 text-gray-300 flex-shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
