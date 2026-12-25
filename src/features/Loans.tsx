import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowLeft, CalendarClock, ChevronDown, Gift, HandCoins, Loader2, Undo2 } from 'lucide-react';
import LoanForm from '../components/LoanForm';
import ConfirmDialog from '../components/ConfirmDialog';
import TransactionForm from './TransactionForm';
import { useAuthStore } from '../store/useAuthStore';
import { useDashboardData } from '../hooks/useDashboardData';
import { useScrollAwareHeader } from '../hooks/useScrollAwareHeader';
import { useSmartBack } from '../hooks/useSmartBack';
import { LenderSummary, summarizeLoans } from '../lib/loans';
import { cn, formatCurrency } from '../lib/utils';
import { forgiveLoanBalance } from '../services/loanService';
import { toast } from '../store/useToastStore';
import type { Transaction } from '../types';

type FormState =
  | { kind: 'new'; type: 'loan' | 'loan_repayment'; lenderName?: string }
  | { kind: 'edit'; movement: Transaction };

export default function Loans() {
  const goBack = useSmartBack('/balance');
  const user = useAuthStore((state) => state.user);
  const canEdit = user?.role !== 'collaborator';
  const { transactions, users, loading } = useDashboardData();
  const { hidden: headerHidden, spacerHeight, headerRef } = useScrollAwareHeader();

  const summary = useMemo(() => summarizeLoans(transactions), [transactions]);
  const open = summary.lenders.filter((l) => l.pending > 0);
  const settled = summary.lenders.filter((l) => l.pending <= 0);

  const [form, setForm] = useState<FormState | null>(null);
  const [expenseToEdit, setExpenseToEdit] = useState<Transaction | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showSettled, setShowSettled] = useState(false);
  const [forgiving, setForgiving] = useState<LenderSummary | null>(null);
  const [saving, setSaving] = useState(false);

  const openMovement = (t: Transaction) => {
    if (!canEdit) return;
    // Préstamo con el que se pagó un gasto: se cambia desde el gasto
    const expense = t.linkedTransactionId ? transactions.find((x) => x.id === t.linkedTransactionId && x.type === 'expense') : undefined;
    if (expense) setExpenseToEdit(expense);
    else setForm({ kind: 'edit', movement: t });
  };

  const handleForgive = async () => {
    if (!forgiving || !user) return;
    setSaving(true);
    try {
      await forgiveLoanBalance({ name: forgiving.name, userId: forgiving.userId }, forgiving.pending, user);
      toast(`Saldo de ${forgiving.name} perdonado: quedó como aporte suyo`);
      setForgiving(null);
    } catch {
      toast('No se pudo guardar. Intenta de nuevo.', { type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const linkedExpense = (t: Transaction) =>
    t.linkedTransactionId ? transactions.find((x) => x.id === t.linkedTransactionId && x.type === 'expense') : undefined;
  // Devolución que alguien pagó de su bolsillo
  const pocketPayer = (t: Transaction) => {
    if (t.type !== 'loan_repayment' || t.forgiven || !t.linkedTransactionId) return undefined;
    const c = transactions.find((x) => x.id === t.linkedTransactionId && x.type === 'contribution');
    return c ? users.find((u) => u.id === c.userId)?.name.split(' ')[0] : undefined;
  };

  const renderLender = (l: LenderSummary) => {
    const isOpen = expanded === l.key;
    return (
      <div key={l.key} className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <button
          onClick={() => setExpanded(isOpen ? null : l.key)}
          aria-expanded={isOpen}
          className="w-full p-4 text-left flex items-start gap-3"
        >
          <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold flex-shrink-0">
            {l.name.charAt(0).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-gray-900 truncate">{l.name}</p>
            <p className="text-xs text-gray-500">
              Prestó {formatCurrency(l.lent)} · devuelto {formatCurrency(l.repaid)}
              {l.forgiven > 0 && ` · perdonado ${formatCurrency(l.forgiven)}`}
            </p>
            {l.nextDue && (
              <p className={cn('text-xs font-semibold mt-1 flex items-center gap-1', l.overdue ? 'text-red-600' : 'text-amber-700')}>
                <CalendarClock className="w-3.5 h-3.5" />
                {l.overdue ? 'Vencido desde' : 'Devolver antes del'} {format(l.nextDue, "d MMM yyyy", { locale: es })}
              </p>
            )}
          </div>
          <div className="text-right flex-shrink-0">
            <p className="text-xs text-gray-500">{l.pending > 0 ? 'Le debemos' : 'Saldado'}</p>
            <p className={cn('text-lg font-bold tabular-nums', l.pending > 0 ? 'text-indigo-700' : 'text-emerald-600')}>
              {formatCurrency(l.pending)}
            </p>
            <ChevronDown className={cn('w-4 h-4 text-gray-300 ml-auto mt-1 transition-transform', isOpen && 'rotate-180')} />
          </div>
        </button>

        {canEdit && l.pending > 0 && (
          <div className="grid grid-cols-2 gap-2 px-4 pb-4">
            <button
              onClick={() => setForm({ kind: 'new', type: 'loan_repayment', lenderName: l.name })}
              className="min-h-11 py-2.5 bg-indigo-600 text-white rounded-xl text-sm font-semibold active:scale-[0.98] transition-all flex items-center justify-center gap-2"
            >
              <Undo2 className="w-4 h-4" /> Devolver
            </button>
            <button
              onClick={() => setForgiving(l)}
              className="min-h-11 py-2.5 bg-gray-100 text-gray-700 rounded-xl text-sm font-semibold hover:bg-gray-200 transition-colors flex items-center justify-center gap-2"
            >
              <Gift className="w-4 h-4" /> Perdonar saldo
            </button>
          </div>
        )}

        {isOpen && (
          <div className="border-t border-gray-100 divide-y divide-gray-50">
            {l.movements.map((t) => {
              const expense = linkedExpense(t);
              const isLoan = t.type === 'loan';
              return (
                <button
                  key={t.id}
                  onClick={() => openMovement(t)}
                  disabled={!canEdit}
                  className="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-gray-50 disabled:hover:bg-transparent"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">
                      {isLoan ? (expense ? `Pagó: ${expense.description}` : 'Préstamo') : t.forgiven ? 'Saldo perdonado' : pocketPayer(t) ? `Devolución · la pagó ${pocketPayer(t)}` : 'Devolución'}
                    </p>
                    <p className="text-xs text-gray-500 truncate">
                      {format(t.date, "d MMM yyyy", { locale: es })}
                      {isLoan && t.dueDate && ` · devolver antes del ${format(t.dueDate, 'd MMM yyyy', { locale: es })}`}
                      {t.notes && ` · ${t.notes}`}
                    </p>
                  </div>
                  <span className={cn('text-sm font-bold tabular-nums flex-shrink-0', isLoan ? 'text-indigo-700' : 'text-emerald-600')}>
                    {isLoan ? '+' : '−'}{formatCurrency(t.amount)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-24 font-sans">
      <header
        ref={headerRef}
        className={cn(
          'fixed top-0 left-0 right-0 z-30 bg-white/90 backdrop-blur-md border-b border-gray-100 px-4 lg:px-8 py-3 lg:py-4 shadow-sm',
          'transition-transform duration-300 ease-in-out',
          headerHidden ? '-translate-y-full' : 'translate-y-0',
        )}
      >
        <div className="flex items-center gap-3">
          <button onClick={goBack} aria-label="Volver" className="p-2.5 -ml-1 hover:bg-gray-100 rounded-full transition-colors text-gray-600">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg lg:text-2xl font-bold text-gray-900">Préstamos</h1>
            <p className="text-xs text-gray-500">Plata que nos prestan y lo que falta devolver</p>
          </div>
        </div>
      </header>
      <div style={{ height: spacerHeight }} />

      <div className="px-4 lg:px-8 pt-4 lg:pt-6 max-w-3xl mx-auto space-y-4">
        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-indigo-600" /></div>
        ) : (
          <>
            <div className="rounded-2xl p-5 text-white shadow-lg bg-gradient-to-br from-indigo-500 to-indigo-700">
              <p className="text-sm opacity-90">Le debemos en total</p>
              <p className="text-3xl font-bold tracking-tight tabular-nums mt-1">{formatCurrency(summary.totalPending)}</p>
              <p className="text-xs opacity-80 mt-1">
                {open.length === 0 ? 'No hay préstamos pendientes' : `${open.length} ${open.length === 1 ? 'persona' : 'personas'}`}
                {summary.overdueCount > 0 && ` · ${summary.overdueCount} con fecha vencida`}
              </p>
            </div>

            {canEdit && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setForm({ kind: 'new', type: 'loan' })}
                  className="min-h-[52px] py-3 bg-indigo-600 text-white rounded-xl font-bold shadow-md active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                >
                  <HandCoins className="w-5 h-5" /> Préstamo recibido
                </button>
                <button
                  onClick={() => setForm({ kind: 'new', type: 'loan_repayment' })}
                  disabled={open.length === 0}
                  className="min-h-[52px] py-3 bg-white border border-gray-200 text-gray-800 rounded-xl font-bold active:scale-[0.98] transition-all disabled:opacity-40 flex items-center justify-center gap-2"
                >
                  <Undo2 className="w-5 h-5" /> Devolver
                </button>
              </div>
            )}

            <p className="text-xs text-gray-500 leading-relaxed px-1">
              Si alguien le paga directo a un proveedor, regístralo como gasto y en <strong>Método de pago</strong> elige "Préstamo de…": quedan el gasto y el préstamo en un solo paso.
            </p>

            {open.map(renderLender)}

            {open.length === 0 && settled.length === 0 && (
              <div className="text-center py-12 bg-white rounded-2xl border border-dashed border-gray-200">
                <HandCoins className="w-10 h-10 mx-auto text-gray-300 mb-3" />
                <p className="text-gray-500 text-sm font-medium">Aún no hay préstamos</p>
              </div>
            )}

            {settled.length > 0 && (
              <div>
                <button
                  onClick={() => setShowSettled(!showSettled)}
                  className="min-h-11 w-full flex items-center justify-between px-1 text-sm font-bold text-gray-500"
                >
                  Saldados ({settled.length})
                  <ChevronDown className={cn('w-4 h-4 transition-transform', showSettled && 'rotate-180')} />
                </button>
                {showSettled && <div className="space-y-3">{settled.map(renderLender)}</div>}
              </div>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={forgiving !== null}
        title={`¿Perdonar el saldo de ${forgiving?.name ?? ''}?`}
        message={
          <>
            Los {formatCurrency(forgiving?.pending ?? 0)} pendientes dejan de ser deuda y quedan como
            {forgiving?.userId ? ` aporte de ${forgiving.name}` : ' una donación'}. La caja no cambia. Se puede deshacer desde su historial.
          </>
        }
        confirmLabel="Sí, perdonar"
        loading={saving}
        onConfirm={handleForgive}
        onCancel={() => setForgiving(null)}
      />

      {form?.kind === 'new' && (
        <LoanForm type={form.type} lenderName={form.lenderName} onClose={() => setForm(null)} />
      )}
      {form?.kind === 'edit' && (
        <LoanForm
          type={form.movement.type === 'loan_repayment' ? 'loan_repayment' : 'loan'}
          editing={form.movement}
          onClose={() => setForm(null)}
        />
      )}
      {expenseToEdit && (
        <TransactionForm transactionToEdit={expenseToEdit} onClose={() => setExpenseToEdit(null)} />
      )}
    </div>
  );
}
