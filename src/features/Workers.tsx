import { useMemo, useState } from 'react';
import { addDays, format } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertTriangle, ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, HardHat, Loader2, Plus, Trash2, X } from 'lucide-react';
import ConfirmDialog from '../components/ConfirmDialog';
import AttendanceSheet from '../components/workers/AttendanceSheet';
import UndatedDaysForm from '../components/workers/UndatedDaysForm';
import WorkerForm from '../components/workers/WorkerForm';
import WorkerPaymentForm from '../components/workers/WorkerPaymentForm';
import TransactionForm from './TransactionForm';
import { useDashboardData } from '../hooks/useDashboardData';
import { useScrollAwareHeader } from '../hooks/useScrollAwareHeader';
import { useSmartBack } from '../hooks/useSmartBack';
import { useWorkers } from '../hooks/useWorkers';
import { cn, formatCurrency } from '../lib/utils';
import { dayKey, dayToDate, rateOn, summarizeCrew, unmarkedDays, weekOf, workDayId, type WorkerSummary } from '../lib/workers';
import { deleteUndatedDays, deleteWorker, setWorkerActive } from '../services/workerService';
import { useAuthStore } from '../store/useAuthStore';
import { toast } from '../store/useToastStore';
import type { Transaction, WorkDay, Worker } from '../types';

type Dialog =
  | { kind: 'day'; date: string }
  | { kind: 'pay' | 'advance'; workerId: string }
  | { kind: 'worker'; editing?: Worker }
  | { kind: 'undated'; worker: Worker }
  | { kind: 'payment'; transaction: Transaction };

type Confirm =
  | { kind: 'leave' | 'remove'; summary: WorkerSummary }
  | { kind: 'undated'; worker: Worker; day: WorkDay };

const shortDay = (key: string) => format(dayToDate(key), 'EEE d MMM', { locale: es });

export default function Workers() {
  const goBack = useSmartBack('/obra');
  const user = useAuthStore((state) => state.user);
  const canEdit = user?.role !== 'collaborator';
  const { transactions, users, projects, loading: dataLoading } = useDashboardData();
  const { workers, workDays, loading, failed } = useWorkers();
  const { hidden: headerHidden, spacerHeight, headerRef } = useScrollAwareHeader();

  const today = dayKey(new Date());
  const [monday, setMonday] = useState(() => weekOf(new Date())[0]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [saving, setSaving] = useState(false);

  const crew = useMemo(() => summarizeCrew(workers, workDays, transactions), [workers, workDays, transactions]);
  const daysById = useMemo(() => new Map(workDays.map((d) => [d.id, d])), [workDays]);
  const active = crew.workers.filter((s) => s.worker.active);
  const inactive = crew.workers.filter((s) => !s.worker.active);
  const week = weekOf(dayToDate(monday));
  const isCurrentWeek = week.includes(today);
  // Fechas a las que les falta anotar a alguien, la más vieja primero
  const missing = useMemo(
    () => [...new Set(workers.flatMap((w) => unmarkedDays(w, workDays)))].sort(),
    [workers, workDays],
  );

  const moveWeek = (weeks: number) => setMonday(dayKey(addDays(dayToDate(monday), weeks * 7)));
  const closeDialog = () => setDialog(null);

  const handleConfirm = async () => {
    if (!confirm || !user) return;
    setSaving(true);
    try {
      if (confirm.kind === 'undated') await deleteUndatedDays(confirm.worker, confirm.day, user);
      else if (confirm.kind === 'remove') await deleteWorker(confirm.summary.worker, user);
      else await setWorkerActive(confirm.summary.worker, false, today, user);
      toast('Cambios guardados');
      setConfirm(null);
    } catch {
      toast('No se pudo guardar. Intenta de nuevo.', { type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const reactivate = async (worker: Worker) => {
    if (!user) return;
    try {
      await setWorkerActive(worker, true, today, user);
      toast(`${worker.name} vuelve a la lista`);
    } catch {
      toast('No se pudo guardar. Intenta de nuevo.', { type: 'error' });
    }
  };

  const renderCell = (summary: WorkerSummary, date: string) => {
    const day = daysById.get(workDayId(summary.worker.id, date));
    const owed = summary.owedDays.some((d) => d.id === day?.id);
    const isFuture = date > today;
    const label = !day ? 'sin anotar' : day.status === 'absent' ? 'no vino' : `${day.status === 'half' ? 'medio día' : 'vino'}, ${owed ? 'se debe' : 'cubierto'}`;
    return (
      <button
        key={date}
        type="button"
        disabled={!canEdit || isFuture || !summary.worker.active}
        onClick={() => setDialog({ kind: 'day', date })}
        aria-label={`${summary.worker.name}, ${shortDay(date)}: ${label}`}
        className="flex flex-col items-center gap-1 py-1"
      >
        <span className={cn('text-[11px]', date === today ? 'font-bold text-orange-600' : 'text-gray-500')}>
          {format(dayToDate(date), 'EEEEE', { locale: es }).toUpperCase()} {Number(date.slice(8))}
        </span>
        <span className={cn(
          'w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold border',
          !day ? 'border-dashed border-gray-300 text-gray-300'
            : day.status === 'absent' ? 'bg-red-50 border-red-200 text-red-600'
            : owed ? 'bg-amber-100 border-amber-300 text-amber-800'
            : 'bg-emerald-100 border-emerald-200 text-emerald-700',
          isFuture && 'opacity-40',
        )}>
          {!day ? '·' : day.status === 'absent' ? <X className="w-4 h-4" /> : day.status === 'half' ? '½' : <Check className="w-4 h-4" />}
        </span>
        <span className="h-3 text-[10px] leading-3 font-bold text-orange-600">{day && day.extra > 0 ? 'extra' : ''}</span>
      </button>
    );
  };

  const renderDetails = (summary: WorkerSummary) => {
    const { worker, owedDays, payments, history } = summary;
    const undated = workDays.filter((d) => d.workerId === worker.id && d.status === 'undated');
    const untouched = payments.length === 0 && history.length === 0 && !workDays.some((d) => d.workerId === worker.id);
    return (
      <div className="border-t border-gray-100 p-4 space-y-4 text-sm">
        {owedDays.length > 0 && (
          <div>
            <p className="font-bold text-gray-700 mb-1">{worker.kind === 'paid' ? 'Días sin pagar completos' : 'Días por anotar como aporte'}</p>
            <p className="text-gray-600">{owedDays.map((d) => (d.status === 'undated' ? `${d.count} sin fecha` : shortDay(d.date))).join(' · ')}</p>
          </div>
        )}
        {undated.map((d) => (
          <div key={d.id} className="flex items-center justify-between gap-2 bg-gray-50 rounded-xl pl-3">
            <span className="text-gray-700 py-2">{d.count} {d.count === 1 ? 'día' : 'días'} sin fecha · {formatCurrency(d.amount)}{d.note && ` · ${d.note}`}</span>
            {canEdit && (
              <button onClick={() => setConfirm({ kind: 'undated', worker, day: d })} aria-label="Eliminar días sin fecha" className="p-3 text-red-500"><Trash2 className="w-4 h-4" /></button>
            )}
          </div>
        ))}
        <div>
          <p className="font-bold text-gray-700 mb-1">{worker.kind === 'paid' ? 'Pagos y adelantos' : 'Trabajo anotado como aporte'}</p>
          {payments.length === 0 && <p className="text-gray-500">Aún no hay.</p>}
          {payments.slice(0, 10).map((t) => (
            <button key={t.id} disabled={!canEdit} onClick={() => setDialog({ kind: 'payment', transaction: t })} className="w-full min-h-11 flex items-center justify-between gap-3 text-left">
              <span className="min-w-0">
                <span className="block text-gray-800 truncate">{t.description}</span>
                <span className="block text-xs text-gray-500">{format(t.date, 'd MMM yyyy', { locale: es })}</span>
              </span>
              <span className="font-bold tabular-nums">{formatCurrency(t.amount)}</span>
            </button>
          ))}
          {payments.length > 10 && <p className="text-xs text-gray-500">Los anteriores están en Movimientos.</p>}
        </div>
        {history.length > 0 && (
          <div>
            <button onClick={() => setShowHistory(!showHistory)} aria-expanded={showHistory} className="w-full min-h-11 flex items-center justify-between gap-3 text-left">
              <span>
                <span className="block font-bold text-gray-700">Historial anterior</span>
                <span className="block text-xs text-gray-500">{history.length} {history.length === 1 ? 'pago' : 'pagos'} de antes de llevar los días</span>
              </span>
              <span className="flex items-center gap-1 font-bold tabular-nums">
                {formatCurrency(history.reduce((s, h) => s + h.amount, 0))}
                <ChevronDown className={cn('w-4 h-4 text-gray-400 transition-transform', showHistory && 'rotate-180')} />
              </span>
            </button>
            {showHistory && history.map(({ transaction: t, amount }) => (
              <button key={t.id} disabled={!canEdit} onClick={() => setDialog({ kind: 'payment', transaction: t })} className="w-full min-h-11 flex items-center justify-between gap-3 text-left">
                <span className="min-w-0">
                  <span className="block text-gray-800 truncate">{t.description}</span>
                  <span className="block text-xs text-gray-500">
                    {format(t.date, 'd MMM yyyy', { locale: es })}{amount !== t.amount && ` · su parte de ${formatCurrency(t.amount)}`}
                  </span>
                </span>
                <span className="font-bold tabular-nums">{formatCurrency(amount)}</span>
              </button>
            ))}
          </div>
        )}
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setDialog({ kind: 'worker', editing: worker })} className="min-h-11 px-4 bg-gray-100 text-gray-700 rounded-xl font-semibold">Editar</button>
            <button onClick={() => setDialog({ kind: 'undated', worker })} className="min-h-11 px-4 bg-gray-100 text-gray-700 rounded-xl font-semibold">Días sin fecha</button>
            {worker.active
              ? <button onClick={() => setConfirm({ kind: untouched ? 'remove' : 'leave', summary })} className="min-h-11 px-4 bg-red-50 text-red-600 rounded-xl font-semibold">{untouched ? 'Eliminar' : 'Ya no trabaja'}</button>
              : <button onClick={() => reactivate(worker)} className="min-h-11 px-4 bg-emerald-50 text-emerald-700 rounded-xl font-semibold">Volvió a trabajar</button>}
          </div>
        )}
      </div>
    );
  };

  const renderWorker = (summary: WorkerSummary) => {
    const { worker, balance } = summary;
    const isOpen = expanded === worker.id;
    const isPaid = worker.kind === 'paid';
    return (
      <div key={worker.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <button onClick={() => { setExpanded(isOpen ? null : worker.id); setShowHistory(false); }} aria-expanded={isOpen} className="w-full px-4 pt-4 pb-2 flex items-start justify-between gap-3 text-left">
          <span className="min-w-0">
            <span className="block font-bold text-gray-900 truncate">{worker.name}</span>
            <span className="block text-xs text-gray-500">{formatCurrency(rateOn(worker.rates, today))} por día</span>
          </span>
          <span className="flex items-start gap-1 text-right flex-shrink-0">
            <span>
              <span className="block text-xs text-gray-500">
                {balance === 0 ? 'Al día' : !isPaid ? 'Por anotar como aporte' : balance > 0 ? 'Se le debe' : 'Recibió por adelantado'}
              </span>
              <span className={cn('block text-lg font-bold tabular-nums', balance === 0 ? 'text-emerald-600' : isPaid && balance > 0 ? 'text-amber-700' : 'text-blue-700')}>
                {formatCurrency(Math.abs(balance))}
              </span>
            </span>
            <ChevronDown className={cn('w-4 h-4 text-gray-400 mt-1 transition-transform', isOpen && 'rotate-180')} />
          </span>
        </button>
        {worker.active && <div className="grid grid-cols-7 px-2 pb-2">{week.map((date) => renderCell(summary, date))}</div>}
        {canEdit && (worker.active || balance > 0) && (
          <div className="flex gap-2 px-4 pb-4">
            {balance > 0 && (
              <button onClick={() => setDialog({ kind: 'pay', workerId: worker.id })} className="flex-1 min-h-11 bg-orange-600 text-white rounded-xl text-sm font-bold active:scale-[0.98] transition-all">
                {isPaid ? 'Pagar' : 'Anotar como aporte'}
              </button>
            )}
            {isPaid && worker.active && (
              <button onClick={() => setDialog({ kind: 'advance', workerId: worker.id })} className="flex-1 min-h-11 bg-gray-100 text-gray-700 rounded-xl text-sm font-semibold">Dar adelanto</button>
            )}
          </div>
        )}
        {isOpen && renderDetails(summary)}
      </div>
    );
  };

  const paying = dialog?.kind === 'pay' || dialog?.kind === 'advance' ? crew.workers.find((s) => s.worker.id === dialog.workerId) : undefined;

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
            <h1 className="text-lg lg:text-2xl font-bold text-gray-900">Trabajadores</h1>
            <p className="text-xs text-gray-500">Quién vino, cuánto se debe y los adelantos</p>
          </div>
        </div>
      </header>
      <div style={{ height: spacerHeight }} />

      <div className="px-4 lg:px-8 pt-4 lg:pt-6 max-w-3xl mx-auto space-y-4">
        {failed ? (
          <p className="text-center text-sm text-red-600 py-12">No se pudieron cargar los trabajadores. Revisa tu conexión y vuelve a intentarlo.</p>
        ) : loading || dataLoading ? (
          <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-orange-600" /></div>
        ) : (
          <>
            <div className="rounded-2xl p-5 text-white shadow-lg bg-gradient-to-br from-orange-500 to-orange-700">
              <p className="text-sm">Les debemos en total</p>
              <p className="text-3xl font-bold tracking-tight tabular-nums mt-1">{formatCurrency(crew.totalOwed)}</p>
              <p className="text-xs mt-1">
                {crew.owedCount === 0 ? 'Todos están al día' : `${crew.owedCount} ${crew.owedCount === 1 ? 'trabajador' : 'trabajadores'} · no se resta de la caja hasta que se pague`}
              </p>
            </div>

            {canEdit && active.length > 0 && (
              <button onClick={() => setDialog({ kind: 'day', date: today })} className="w-full min-h-[52px] py-3 bg-orange-600 text-white rounded-xl font-bold shadow-md active:scale-[0.98] transition-all flex items-center justify-center gap-2">
                <ClipboardCheck className="w-5 h-5" /> Anotar quién vino hoy
              </button>
            )}

            {canEdit && missing.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3">
                <p className="text-sm font-semibold text-amber-900 flex items-center gap-2"><AlertTriangle className="w-4 h-4 flex-shrink-0" /> Falta anotar a alguien estos días</p>
                <div className="flex flex-wrap gap-2 mt-2">
                  {missing.slice(0, 6).map((date) => (
                    <button key={date} onClick={() => { setMonday(weekOf(dayToDate(date))[0]); setDialog({ kind: 'day', date }); }} className="min-h-11 px-3 bg-white border border-amber-300 rounded-xl text-sm font-medium text-amber-900">
                      {shortDay(date)}
                    </button>
                  ))}
                  {missing.length > 6 && <span className="self-center text-xs text-amber-900">y {missing.length - 6} más</span>}
                </div>
              </div>
            )}

            {active.length > 0 && (
              <>
                <div className="flex items-center justify-between bg-white rounded-2xl border border-gray-100 shadow-sm">
                  <button onClick={() => moveWeek(-1)} aria-label="Semana anterior" className="p-3.5 text-gray-600"><ChevronLeft className="w-5 h-5" /></button>
                  <div className="text-center">
                    <p className="text-sm font-bold text-gray-900">{format(dayToDate(week[0]), 'd MMM', { locale: es })} – {format(dayToDate(week[6]), 'd MMM yyyy', { locale: es })}</p>
                    {isCurrentWeek
                      ? <p className="text-xs text-gray-500">Esta semana</p>
                      : <button onClick={() => setMonday(weekOf(new Date())[0])} className="text-xs font-semibold text-orange-600 px-3 py-1">Volver a esta semana</button>}
                  </div>
                  <button onClick={() => moveWeek(1)} disabled={isCurrentWeek} aria-label="Semana siguiente" className="p-3.5 text-gray-600 disabled:opacity-30"><ChevronRight className="w-5 h-5" /></button>
                </div>
                {active.map(renderWorker)}
                <p className="text-xs text-gray-500 px-1 leading-relaxed">
                  <strong className="text-emerald-700">Verde</strong>: vino y ya está cubierto. <strong className="text-amber-700">Amarillo</strong>: vino y se debe. <strong className="text-red-600">Rojo</strong>: no vino, no se debe. <strong>Punto</strong>: sin anotar.
                </p>
              </>
            )}

            {workers.length === 0 && (
              <div className="text-center py-12 bg-white rounded-2xl border border-dashed border-gray-200">
                <HardHat className="w-10 h-10 mx-auto text-gray-300 mb-3" />
                <p className="text-gray-500 text-sm font-medium">Aún no hay trabajadores</p>
              </div>
            )}

            {canEdit && (
              <button onClick={() => setDialog({ kind: 'worker' })} className="w-full min-h-[52px] py-3 bg-white border border-gray-200 text-gray-800 rounded-xl font-bold flex items-center justify-center gap-2">
                <Plus className="w-5 h-5" /> Agregar trabajador
              </button>
            )}

            {inactive.length > 0 && (
              <div>
                <button onClick={() => setShowInactive(!showInactive)} aria-expanded={showInactive} className="min-h-11 w-full flex items-center justify-between px-1 text-sm font-bold text-gray-500">
                  Ya no trabajan ({inactive.length})
                  <ChevronDown className={cn('w-4 h-4 transition-transform', showInactive && 'rotate-180')} />
                </button>
                {showInactive && <div className="space-y-3">{inactive.map(renderWorker)}</div>}
              </div>
            )}
          </>
        )}
      </div>

      {dialog?.kind === 'day' && (
        <AttendanceSheet date={dialog.date} workers={active.map((s) => s.worker)} workDays={workDays} projects={projects} onClose={closeDialog} />
      )}
      {paying && (dialog?.kind === 'pay' || dialog?.kind === 'advance') && (
        <WorkerPaymentForm summary={paying} workDays={workDays} mode={dialog.kind} onClose={closeDialog} />
      )}
      {dialog?.kind === 'worker' && (
        <WorkerForm editing={dialog.editing} workers={workers} workDays={workDays} users={users} onClose={closeDialog} />
      )}
      {dialog?.kind === 'undated' && <UndatedDaysForm worker={dialog.worker} onClose={closeDialog} />}
      {dialog?.kind === 'payment' && <TransactionForm transactionToEdit={dialog.transaction} onClose={closeDialog} />}

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.kind === 'undated' ? '¿Eliminar estos días?' : confirm?.kind === 'remove' ? `¿Eliminar a ${confirm.summary.worker.name}?` : `¿${confirm?.summary.worker.name ?? ''} ya no trabaja?`}
        message={confirm?.kind === 'undated' ? 'Dejarán de sumar a lo que se le debe.'
          : confirm?.kind === 'remove' ? 'No tiene días ni pagos anotados.'
          : confirm && confirm.summary.balance > 0 ? `Aún hay ${formatCurrency(confirm.summary.balance)} pendientes. Seguirán apareciendo hasta que se registren.`
          : confirm && confirm.summary.balance < 0 ? `Recibió ${formatCurrency(-confirm.summary.balance)} por adelantado que no ha trabajado. Quedará anotado en su historial.`
          : 'Está al día. Su historial se conserva y puede volver cuando quieran.'}
        confirmLabel={confirm?.kind === 'leave' ? 'Sí, ya no trabaja' : 'Sí, eliminar'}
        loading={saving}
        onConfirm={handleConfirm}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
