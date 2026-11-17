import { FormEvent, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { AlertTriangle, Calendar, Check, Clock, HandCoins, Loader2, Trash2, Undo2, UserRound, Wallet, X } from 'lucide-react';
import AmountInput from './AmountInput';
import ConfirmDialog from './ConfirmDialog';
import { useDashboardData } from '../hooks/useDashboardData';
import { useModalHistory } from '../hooks/useModalHistory';
import { useAuthStore } from '../store/useAuthStore';
import { toast } from '../store/useToastStore';
import { cn, formatCurrency } from '../lib/utils';
import { lenderKey, summarizeLoans } from '../lib/loans';
import { createLoanMovement, createPocketRepayment, updateLoanMovement } from '../services/loanService';
import { deleteTransaction } from '../services/transactionService';
import type { Transaction } from '../types';

interface LoanFormProps {
  type: 'loan' | 'loan_repayment';
  onClose: () => void;
  editing?: Transaction; // Préstamo o devolución que se edita
  duplicateFrom?: Transaction; // Copia los datos con la fecha de hoy
  lenderName?: string; // Prestamista preseleccionado (p. ej. al devolver desde su tarjeta)
}

const toDateInput = (d: Date) => format(d, 'yyyy-MM-dd');
const parseDay = (value: string) => {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export default function LoanForm({ type, onClose, editing, duplicateFrom, lenderName: presetLender }: LoanFormProps) {
  const { users, transactions, totalInBox } = useDashboardData();
  const user = useAuthStore((state) => state.user);
  const source = editing ?? duplicateFrom;
  const isRepayment = type === 'loan_repayment';
  const forgiven = !!editing?.forgiven;

  const [lender, setLender] = useState(() => {
    if (source?.lenderName) return source.lenderName;
    if (presetLender) return presetLender;
    // Al devolver, si solo se le debe a una persona, ya queda elegida
    if (isRepayment) {
      const pending = summarizeLoans(transactions).lenders.filter((l) => l.pending > 0);
      if (pending.length === 1) return pending[0].name;
    }
    return '';
  });
  // Devolución: 'caja' o el id de quien la pagó de su bolsillo (queda como aporte suyo)
  const linkedContribution = editing?.linkedTransactionId && !forgiven
    ? transactions.find((t) => t.id === editing.linkedTransactionId && t.type === 'contribution')
    : undefined;
  const [payer, setPayer] = useState<string>(linkedContribution?.userId ?? 'caja');
  const payerUser = users.find((u) => u.id === payer);
  const [amount, setAmount] = useState(source ? String(Math.round(source.amount)) : '');
  const [date, setDate] = useState(toDateInput(editing?.date ?? new Date()));
  const [time, setTime] = useState(format(editing?.date ?? new Date(), 'HH:mm'));
  const [dueDate, setDueDate] = useState(source?.dueDate ? toDateInput(source.dueDate) : '');
  const [notes, setNotes] = useState(source?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useModalHistory(true, onClose);

  const summary = useMemo(() => summarizeLoans(transactions), [transactions]);
  // Sugerencias: quienes ya prestaron y los usuarios de la app
  const suggestions = useMemo(() => {
    const names = new Map<string, string>();
    for (const l of summary.lenders) names.set(l.key, l.name);
    for (const u of users) if (!names.has(lenderKey(u.name))) names.set(lenderKey(u.name), u.name);
    return Array.from(names.values()).sort((a, b) => a.localeCompare(b));
  }, [summary, users]);

  const current = summary.lenders.find((l) => l.key === lenderKey(lender));

  // Personas para elegir con un toque
  const lenderChips = useMemo(() => {
    if (isRepayment) {
      // Solo a quienes se les debe (y la persona de la devolución que se edita)
      const editingKey = editing?.lenderName ? lenderKey(editing.lenderName) : null;
      return summary.lenders
        .filter((l) => l.pending > 0 || l.key === editingKey)
        .map((l) => ({ key: l.key, name: l.name, pending: l.pending + (l.key === editingKey ? editing!.amount : 0) }));
    }
    // Quienes ya han prestado primero, luego los usuarios de la app
    const list = summary.lenders.map((l) => ({ key: l.key, name: l.name, pending: l.pending }));
    for (const u of users) {
      const key = lenderKey(u.name);
      if (!list.some((c) => c.key === key)) list.push({ key, name: u.name, pending: 0 });
    }
    return list.slice(0, 8);
  }, [isRepayment, editing, summary, users]);
  // Al editar una devolución, su propio monto no cuenta como ya devuelto
  const pendingForRepayment = (current?.pending ?? 0) + (editing && isRepayment ? editing.amount : 0);

  const title = forgiven ? 'Saldo perdonado'
    : editing ? (isRepayment ? 'Editar devolución' : 'Editar préstamo')
    : isRepayment ? 'Devolver préstamo' : 'Préstamo recibido';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || !user || forgiven) return;
    setError('');
    const name = lender.trim().replace(/\s+/g, ' ');
    const value = parseFloat(amount);
    if (!name) return setError(isRepayment ? '¿A quién se le devuelve?' : '¿Quién prestó la plata?');
    if (!value || value <= 0) return setError('Ingresa un monto válido');
    if (isRepayment && !editing && payer !== 'caja' && !payerUser) return setError('¿Quién la pagó de su bolsillo?');
    if (isRepayment && value > pendingForRepayment + 0.5) {
      return setError(pendingForRepayment > 0
        ? `A ${name} solo se le deben ${formatCurrency(pendingForRepayment)}`
        : `No hay préstamos pendientes con ${name}`);
    }
    const [hours, minutes] = time.split(':').map(Number);
    const when = parseDay(date);
    when.setHours(hours, minutes);
    if (when.getTime() > Date.now()) return setError('La fecha y hora no pueden ser futuras');

    const input = {
      type,
      amount: value,
      // Se conserva cómo se escribió la primera vez para agrupar en una sola tarjeta
      lenderName: current?.name ?? name,
      lenderUserId: current?.userId ?? users.find((u) => lenderKey(u.name) === lenderKey(name))?.id ?? null,
      date: when,
      dueDate: !isRepayment && dueDate ? parseDay(dueDate) : null,
      notes: notes.trim(),
    };

    setSaving(true);
    try {
      if (editing) await updateLoanMovement(editing, input, user);
      else if (isRepayment && payerUser) await createPocketRepayment(input, payerUser, user);
      else await createLoanMovement(input, user);
      toast(editing ? 'Cambios guardados' : isRepayment ? 'Devolución registrada' : 'Préstamo registrado');
      onClose();
    } catch (err) {
      console.error('Error al guardar el préstamo:', err);
      setError('Error al guardar. Intenta nuevamente.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editing || !user) return;
    setSaving(true);
    try {
      await deleteTransaction({
        id: editing.id,
        deletedBy: user.id,
        deletedByName: user.name,
        description: editing.description,
        projectName: editing.project,
        linkedTransactionId: editing.linkedTransactionId,
        before: editing,
      });
      toast(forgiven ? 'Se deshizo el perdón: el saldo vuelve a ser deuda' : isRepayment ? 'Devolución eliminada' : 'Préstamo eliminado');
      onClose();
    } catch {
      setError('Error al eliminar. Intenta nuevamente.');
    } finally {
      setSaving(false);
      setConfirmDelete(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-in fade-in" onClick={onClose} />
      <div className="relative bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[95dvh] overflow-y-auto animate-in slide-in-from-bottom-10 sm:zoom-in-95 duration-300">
        <div className="w-12 h-1.5 bg-gray-200 rounded-full mx-auto mt-3 mb-1 sm:hidden" />
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-100 text-indigo-600 rounded-full">
              {isRepayment ? <Undo2 className="w-6 h-6" /> : <HandCoins className="w-6 h-6" />}
            </div>
            <h2 className="text-xl font-bold text-gray-900">{title}</h2>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="p-2.5 bg-gray-100 hover:bg-gray-200 rounded-full transition-colors">
            <X className="w-5 h-5 text-gray-600" />
          </button>
        </div>

        {forgiven ? (
          <div className="p-6 space-y-5">
            <p className="text-3xl font-bold text-gray-900 tabular-nums">{formatCurrency(editing!.amount)}</p>
            <p className="text-sm text-gray-700 leading-relaxed">
              <strong>{editing!.lenderName}</strong> dijo que no le devolvieran este saldo. Dejó de ser deuda y quedó registrado como aporte suyo. La caja no cambió.
            </p>
            <p className="text-xs text-gray-500">{format(editing!.date, "d MMM yyyy • HH:mm")}</p>
            <button
              onClick={() => setConfirmDelete(true)}
              className="w-full py-3 bg-red-50 text-red-600 rounded-xl font-semibold hover:bg-red-100 transition-colors flex items-center justify-center gap-2"
            >
              <Undo2 className="w-4 h-4" /> Deshacer perdón
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            {error && (
              <div className="bg-red-50 text-red-600 text-sm p-4 rounded-xl flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                <p>{error}</p>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 ml-1">
                {isRepayment ? 'Monto que se devuelve' : 'Monto prestado'}
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-3xl font-light text-gray-400">$</span>
                <AmountInput
                  value={amount}
                  onChange={setAmount}
                  placeholder="0"
                  aria-label="Monto"
                  autoFocus={!source}
                  className="w-full pl-10 pr-4 py-4 text-4xl font-bold text-gray-900 bg-indigo-50/50 border-2 border-transparent focus:border-indigo-500 rounded-2xl focus:bg-white focus:outline-none transition-all placeholder:text-gray-300"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block ml-1">
                {isRepayment ? '¿A quién se le devuelve?' : '¿Quién prestó?'}
              </label>
              {lenderChips.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2">
                  {lenderChips.map((c) => {
                    const active = lenderKey(lender) === c.key;
                    return (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() => setLender(c.name)}
                        aria-pressed={active}
                        className={cn(
                          'min-h-11 px-3 py-1.5 rounded-full border text-sm font-medium transition-colors flex items-center gap-1.5',
                          active ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-indigo-200 text-indigo-800 hover:bg-indigo-50',
                        )}
                      >
                        {c.name}
                        {isRepayment && (
                          <span className={cn('text-xs font-semibold tabular-nums', active ? 'text-indigo-100' : 'text-indigo-500')}>
                            {formatCurrency(c.pending)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
              {isRepayment ? (
                lenderChips.length === 0 && <p className="text-sm text-gray-500 ml-1">No hay préstamos pendientes por devolver.</p>
              ) : (
                <>
                  <input
                    type="text"
                    list="lender-suggestions"
                    value={lender}
                    onChange={(e) => setLender(e.target.value)}
                    placeholder={lenderChips.length > 0 ? 'U otro nombre, ej: Tío Carlos' : 'Ej: Mamá, Papá, Tío Carlos...'}
                    aria-label="Quién prestó"
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 focus:bg-white outline-none transition-all font-medium"
                  />
                  <datalist id="lender-suggestions">
                    {suggestions.map((n) => <option key={n} value={n} />)}
                  </datalist>
                </>
              )}
              {current && current.pending > 0 && (
                <div className="flex items-center justify-between gap-3 mt-2 ml-1">
                  <p className="text-xs text-indigo-700">
                    Hoy se le deben {formatCurrency(isRepayment ? pendingForRepayment : current.pending)}
                  </p>
                  {isRepayment && Math.round(parseFloat(amount) || 0) !== Math.round(pendingForRepayment) && (
                    <button
                      type="button"
                      onClick={() => setAmount(String(Math.round(pendingForRepayment)))}
                      className="min-h-9 px-3 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-full transition-colors"
                    >
                      Devolver todo
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* ¿CON QUÉ SE DEVUELVE? */}
            {isRepayment && (
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block ml-1">¿Con qué se devuelve?</label>
                {editing ? (
                  <p className="text-sm text-gray-700 bg-gray-50 border border-gray-100 rounded-xl p-3">
                    {payerUser
                      ? <>La pagó <strong>{payerUser.name}</strong> de su bolsillo y quedó como aporte suyo.</>
                      : 'Con plata de la caja común.'}
                  </p>
                ) : (
                  <>
                    <div role="radiogroup" aria-label="Con qué se devuelve" className="grid grid-cols-2 gap-2">
                      {[
                        { id: 'caja', icon: Wallet, label: 'Caja común', hint: `Hay ${formatCurrency(totalInBox)}` },
                        { id: 'pocket', icon: UserRound, label: 'De su bolsillo', hint: 'Cuenta como aporte' },
                      ].map(({ id, icon: Icon, label, hint }) => {
                        const active = id === 'caja' ? payer === 'caja' : payer !== 'caja';
                        return (
                          <button
                            key={id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => {
                              if (active) return;
                              setPayer(id === 'caja' ? 'caja' : user?.role !== 'collaborator' ? user?.id ?? '' : '');
                            }}
                            className={cn(
                              'relative min-h-[76px] p-2.5 rounded-xl border-2 text-left flex flex-col justify-between transition-all active:scale-[0.98]',
                              active ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200 bg-white hover:bg-gray-50',
                            )}
                          >
                            <Icon className={cn('w-5 h-5', active ? 'text-indigo-600' : 'text-gray-400')} />
                            <span>
                              <span className={cn('block text-sm font-bold leading-tight', active ? 'text-indigo-900' : 'text-gray-800')}>{label}</span>
                              <span className="block text-[11px] leading-tight text-gray-500 mt-0.5">{hint}</span>
                            </span>
                            {active && (
                              <span className="absolute top-2 right-2 w-4 h-4 rounded-full bg-indigo-600 flex items-center justify-center">
                                <Check className="w-3 h-3 text-white" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {payer === 'caja' && (parseFloat(amount) || 0) > totalInBox && (
                      <p className="text-xs text-red-600 font-medium mt-2 ml-1">
                        En la caja solo hay {formatCurrency(totalInBox)}. Si alguien la paga de su bolsillo, elige esa opción.
                      </p>
                    )}

                    {payer !== 'caja' && (
                      <div className="mt-3 p-3 bg-gray-50 rounded-xl border border-gray-100">
                        <p className="text-xs font-semibold text-gray-600 mb-2">¿Quién la paga?</p>
                        <div className="flex flex-wrap gap-2">
                          {users.map((u) => {
                            const active = payer === u.id;
                            return (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() => setPayer(u.id)}
                                aria-pressed={active}
                                className={cn(
                                  'min-h-11 pl-1.5 pr-3 py-1.5 rounded-full border text-sm font-medium flex items-center gap-2 transition-colors',
                                  active ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-100',
                                )}
                              >
                                <span className={cn('w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold', active ? 'bg-white/20' : 'bg-gray-100 text-gray-600')}>
                                  {u.name.charAt(0).toUpperCase()}
                                </span>
                                {u.name.split(' ')[0]}{u.id === user?.id ? ' (Yo)' : ''}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="grid grid-cols-3 gap-4">
              <div className="col-span-2">
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block ml-1">Fecha</label>
                <div className="relative">
                  <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    max={toDateInput(new Date())}
                    required
                    className="w-full pl-10 pr-3 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-indigo-500 focus:bg-white outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block ml-1">Hora</label>
                <div className="relative">
                  <Clock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    required
                    className="w-full pl-9 pr-2 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-indigo-500 focus:bg-white outline-none"
                  />
                </div>
              </div>
            </div>

            {!isRepayment && (
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block ml-1">Devolver antes de (opcional)</label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-indigo-500 focus:bg-white outline-none"
                />
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block ml-1">Notas (opcional)</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder={isRepayment ? 'Ej: transferencia a su cuenta' : 'Ej: transfirió a la cuenta de Martha'}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 focus:bg-white outline-none transition-all resize-none"
              />
            </div>

            <p className="text-xs text-indigo-800 bg-indigo-50/70 border border-indigo-100 rounded-xl p-3 leading-relaxed">
              {isRepayment
                ? payerUser
                  ? `No sale de la caja: ${payerUser.name.split(' ')[0]} la paga de su bolsillo y se le suma como aporte. La deuda baja igual.`
                  : 'La plata sale de la caja común. No es un gasto de la obra ni cambia el balance de nadie.'
                : 'La plata entra a la caja común como deuda del grupo. No es un aporte de nadie.'}
            </p>

            <div className="pt-1 flex flex-col gap-3">
              <button
                type="submit"
                disabled={saving}
                className="w-full py-4 bg-indigo-600 text-white rounded-xl font-bold shadow-lg shadow-indigo-200 active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : isRepayment ? <Undo2 className="w-5 h-5" /> : <HandCoins className="w-5 h-5" />}
                {editing ? 'Guardar cambios' : isRepayment ? 'Registrar devolución' : 'Registrar préstamo'}
              </button>
              {editing && (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="w-full py-3 bg-red-50 text-red-600 rounded-xl font-semibold hover:bg-red-100 transition-colors flex items-center justify-center gap-2"
                >
                  <Trash2 className="w-4 h-4" /> Eliminar
                </button>
              )}
            </div>
          </form>
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title={forgiven ? '¿Deshacer el perdón?' : isRepayment ? '¿Eliminar la devolución?' : '¿Eliminar el préstamo?'}
        message={forgiven
          ? 'El saldo vuelve a ser deuda y se elimina el aporte que se había registrado.'
          : 'Cambiarán la caja y lo que se le debe a esta persona.'}
        confirmLabel={forgiven ? 'Sí, deshacer' : 'Sí, eliminar'}
        loading={saving}
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
