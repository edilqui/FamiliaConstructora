import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { ChevronDown, Loader2, Trash2 } from 'lucide-react';
import ConfirmDialog from '../components/ConfirmDialog';
import AttendanceSheet from '../components/workers/AttendanceSheet';
import PageHeader from '../components/workers/PageHeader';
import UndatedDaysForm from '../components/workers/UndatedDaysForm';
import WorkerCalendar from '../components/workers/WorkerCalendar';
import WorkerForm from '../components/workers/WorkerForm';
import WorkerPaymentForm from '../components/workers/WorkerPaymentForm';
import TransactionForm from './TransactionForm';
import { useDashboardData } from '../hooks/useDashboardData';
import { runAfterModalClosed } from '../hooks/useModalHistory';
import { useSmartBack } from '../hooks/useSmartBack';
import { useWorkers } from '../hooks/useWorkers';
import { cn, formatCurrency } from '../lib/utils';
import { attendanceStats, dayKey, dayToDate, paidByMonth, rateOn, summarizeWorker } from '../lib/workers';
import { deleteUndatedDays, deleteWorker, setWorkerActive } from '../services/workerService';
import { useAuthStore } from '../store/useAuthStore';
import { toast } from '../store/useToastStore';
import type { Transaction, WorkDay } from '../types';

type Dialog =
  | { kind: 'pay' | 'advance' | 'edit' | 'undated' }
  | { kind: 'day'; date: string }
  | { kind: 'payment'; transaction: Transaction };
type Confirm = { kind: 'leave' | 'remove' } | { kind: 'undated'; day: WorkDay };

const monthName = (month: string) => format(dayToDate(`${month}-01`), 'MMMM yyyy', { locale: es });

export default function WorkerDetail() {
  const { workerId } = useParams();
  const [params] = useSearchParams();
  const goBack = useSmartBack('/obra/trabajadores');
  const user = useAuthStore((state) => state.user);
  const canEdit = user?.role !== 'collaborator';
  const { transactions, users, projects, loading: dataLoading } = useDashboardData();
  const { workers, workDays, loading, failed } = useWorkers();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [openMonth, setOpenMonth] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { window.scrollTo(0, 0); }, [workerId]);

  const worker = workers.find((w) => w.id === workerId);
  const summary = useMemo(() => worker && summarizeWorker(worker, workDays, transactions), [worker, workDays, transactions]);
  const today = dayKey(new Date());
  const closeDialog = () => setDialog(null);

  if (failed || loading || dataLoading || !worker || !summary) {
    return (
      <div className="min-h-screen bg-gray-50">
        <PageHeader title="Trabajador" subtitle="" fallback="/obra/trabajadores" />
        {failed ? <p className="text-center text-sm text-red-600 py-12">No se pudo cargar. Revisa tu conexión y vuelve a intentarlo.</p>
          : loading || dataLoading ? <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-orange-600" /></div>
          : <p className="text-center text-sm text-gray-500 py-12">Este trabajador ya no existe.</p>}
      </div>
    );
  }

  const { balance } = summary;
  const isPaid = worker.kind === 'paid';
  const months = paidByMonth(summary);
  const total = months.reduce((s, m) => s + m.total, 0);
  const highest = Math.max(1, ...months.map((m) => m.total));
  const stats = attendanceStats(worker.id, workDays);
  const undated = workDays.filter((d) => d.workerId === worker.id && d.status === 'undated');
  const untouched = months.length === 0 && !workDays.some((d) => d.workerId === worker.id);

  const run = async (action: () => Promise<void>, message: string) => {
    setSaving(true);
    try {
      await action();
      toast(message);
      setConfirm(null);
      return true;
    } catch {
      toast('No se pudo guardar. Intenta de nuevo.', { type: 'error' });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleConfirm = async () => {
    if (!confirm || !user) return;
    if (confirm.kind === 'undated') await run(() => deleteUndatedDays(worker, confirm.day, user), 'Días eliminados');
    else if (confirm.kind === 'leave') await run(() => setWorkerActive(worker, false, today, user), 'Cambios guardados');
    else if (await run(() => deleteWorker(worker, user), `${worker.name} eliminado`)) runAfterModalClosed(goBack);
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-24 font-sans">
      <PageHeader
        title={worker.name}
        subtitle={`${formatCurrency(rateOn(worker.rates, today))} por día${worker.active ? '' : ' · ya no trabaja'}`}
        fallback="/obra/trabajadores"
        action={canEdit && <button onClick={() => setDialog({ kind: 'edit' })} className="min-h-11 px-4 bg-gray-100 text-gray-700 rounded-xl text-sm font-semibold">Editar</button>}
      />

      <div className="px-4 lg:px-8 pt-4 lg:pt-6 max-w-3xl mx-auto space-y-4">
        <section className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <p className="text-sm text-gray-600">
            {balance === 0 ? 'Está al día' : !isPaid ? 'Trabajo por anotar como aporte' : balance > 0 ? 'Se le debe' : 'Recibió por adelantado'}
          </p>
          <p className={cn('text-3xl font-bold tabular-nums', balance === 0 ? 'text-emerald-700' : isPaid && balance > 0 ? 'text-amber-700' : 'text-blue-700')}>
            {formatCurrency(Math.abs(balance))}
          </p>
          {balance < 0 && <p className="text-xs text-gray-500 mt-1">Se descuenta de los días que trabaje.</p>}
          {canEdit && (balance > 0 || (isPaid && worker.active)) && (
            <div className="flex gap-2 mt-3">
              {balance > 0 && (
                <button onClick={() => setDialog({ kind: 'pay' })} className="flex-1 min-h-11 bg-orange-600 text-white rounded-xl text-sm font-bold active:scale-[0.98] transition-all">
                  {isPaid ? 'Pagar' : 'Anotar como aporte'}
                </button>
              )}
              {isPaid && worker.active && (
                <button onClick={() => setDialog({ kind: 'advance' })} className="flex-1 min-h-11 bg-gray-100 text-gray-700 rounded-xl text-sm font-semibold">Dar adelanto</button>
              )}
            </div>
          )}
        </section>

        <WorkerCalendar
          summary={summary} workDays={workDays} projects={projects} canEdit={canEdit}
          startPainting={canEdit && worker.active && params.get('marcar') === '1'}
          onOpenDay={(date) => setDialog({ kind: 'day', date })}
        />

        {undated.map((d) => (
          <div key={d.id} className="flex items-center justify-between gap-2 bg-white rounded-2xl border border-gray-100 shadow-sm pl-4 text-sm">
            <span className="text-gray-700 py-3">{d.count} {d.count === 1 ? 'día' : 'días'} sin fecha · {formatCurrency(d.amount)}{d.note && ` · ${d.note}`}</span>
            {canEdit && <button onClick={() => setConfirm({ kind: 'undated', day: d })} aria-label="Eliminar días sin fecha" className="p-3.5 text-red-600"><Trash2 className="w-4 h-4" /></button>}
          </div>
        ))}

        <section className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm text-gray-600">{isPaid ? 'Pagado en todo el tiempo' : 'Aportado con su trabajo en todo el tiempo'}</h2>
          <p className="text-2xl font-bold text-gray-900 tabular-nums">{formatCurrency(total)}</p>
          {months.length === 0 ? <p className="text-sm text-gray-500 mt-2">Aún no hay pagos.</p> : (
            <>
              <p className="text-xs text-gray-500 mb-2">{isPaid ? 'Incluye adelantos. ' : ''}Toca un mes para ver el detalle.</p>
              {months.map((m) => (
                <div key={m.month} className="border-t border-gray-100">
                  <button onClick={() => setOpenMonth(openMonth === m.month ? null : m.month)} aria-expanded={openMonth === m.month} className="w-full py-2.5 text-left">
                    <span className="flex items-center justify-between gap-2 text-sm">
                      <span className="text-gray-700 first-letter:uppercase inline-block">{monthName(m.month)}</span>
                      <span className="flex items-center gap-1 font-bold tabular-nums">{formatCurrency(m.total)}<ChevronDown className={cn('w-4 h-4 text-gray-400 transition-transform', openMonth === m.month && 'rotate-180')} /></span>
                    </span>
                    <span className="block h-2 mt-1.5 bg-gray-100 rounded-full overflow-hidden"><span className="block h-full bg-orange-500 rounded-full" style={{ width: `${(m.total / highest) * 100}%` }} /></span>
                  </button>
                  {openMonth === m.month && m.entries.map(({ transaction: t, amount }) => (
                    <button key={t.id} disabled={!canEdit} onClick={() => setDialog({ kind: 'payment', transaction: t })} className="w-full min-h-11 pl-3 py-1 flex items-center justify-between gap-3 text-left text-sm">
                      <span className="min-w-0">
                        <span className="block text-gray-800 truncate">{t.description}</span>
                        <span className="block text-xs text-gray-500">{format(t.date, 'd MMM', { locale: es })}{amount !== t.amount && ` · su parte de ${formatCurrency(t.amount)}`}</span>
                      </span>
                      <span className="tabular-nums text-gray-700">{formatCurrency(amount)}</span>
                    </button>
                  ))}
                </div>
              ))}
            </>
          )}
        </section>

        {(stats.since || undated.length > 0) && (
          <section className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              {[[stats.worked.toLocaleString('es-CO'), 'días trabajados'], [String(stats.absent), stats.absent === 1 ? 'falta' : 'faltas'], [formatCurrency(stats.extras), 'en extras']].map(([value, label]) => (
                <div key={label}><p className="font-bold text-gray-900 tabular-nums">{value}</p><p className="text-xs text-gray-500">{label}</p></div>
              ))}
            </div>
            {stats.since && <p className="text-xs text-gray-500 text-center mt-2">Desde el {format(dayToDate(stats.since), "d 'de' MMMM yyyy", { locale: es })}, cuando se empezaron a anotar sus días</p>}
          </section>
        )}

        {canEdit && (
          <div className="flex flex-wrap gap-2 text-sm">
            <button onClick={() => setDialog({ kind: 'undated' })} className="flex-1 min-h-11 px-4 bg-white border border-gray-200 text-gray-700 rounded-xl font-semibold">Días sin fecha</button>
            {worker.active
              ? <button onClick={() => setConfirm({ kind: untouched ? 'remove' : 'leave' })} className="flex-1 min-h-11 px-4 bg-red-50 text-red-700 rounded-xl font-semibold">{untouched ? 'Eliminar' : 'Ya no trabaja'}</button>
              : <button onClick={() => user && run(() => setWorkerActive(worker, true, today, user), `${worker.name} vuelve a la lista`)} className="flex-1 min-h-11 px-4 bg-emerald-50 text-emerald-700 rounded-xl font-semibold">Volvió a trabajar</button>}
          </div>
        )}
      </div>

      {dialog?.kind === 'day' && <AttendanceSheet date={dialog.date} workers={[worker]} workDays={workDays} projects={projects} onClose={closeDialog} />}
      {(dialog?.kind === 'pay' || dialog?.kind === 'advance') && <WorkerPaymentForm summary={summary} workDays={workDays} mode={dialog.kind} onClose={closeDialog} />}
      {dialog?.kind === 'edit' && <WorkerForm editing={worker} workers={workers} workDays={workDays} users={users} onClose={closeDialog} />}
      {dialog?.kind === 'undated' && <UndatedDaysForm worker={worker} onClose={closeDialog} />}
      {dialog?.kind === 'payment' && <TransactionForm transactionToEdit={dialog.transaction} onClose={closeDialog} />}

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.kind === 'undated' ? '¿Eliminar estos días?' : confirm?.kind === 'remove' ? `¿Eliminar a ${worker.name}?` : `¿${worker.name} ya no trabaja?`}
        message={confirm?.kind === 'undated' ? 'Dejarán de sumar a lo que se le debe.'
          : confirm?.kind === 'remove' ? 'No tiene días ni pagos anotados.'
          : balance > 0 ? `Aún hay ${formatCurrency(balance)} pendientes. Seguirán apareciendo hasta que se registren.`
          : balance < 0 ? `Recibió ${formatCurrency(-balance)} por adelantado que no ha trabajado. Quedará anotado en su historial.`
          : 'Está al día. Su historial se conserva y puede volver cuando quieran.'}
        confirmLabel={confirm?.kind === 'leave' ? 'Sí, ya no trabaja' : 'Sí, eliminar'}
        loading={saving}
        onConfirm={handleConfirm}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
