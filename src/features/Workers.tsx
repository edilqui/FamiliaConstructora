import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { addDays, format } from 'date-fns';
import { es } from 'date-fns/locale';
import { BarChart3, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, HandCoins, HardHat, Loader2, Plus } from 'lucide-react';
import AttendanceSheet from '../components/workers/AttendanceSheet';
import DayMark, { DayLegend } from '../components/workers/DayMark';
import PageHeader from '../components/workers/PageHeader';
import PayWeekSheet from '../components/workers/PayWeekSheet';
import WorkerForm from '../components/workers/WorkerForm';
import { useDashboardData } from '../hooks/useDashboardData';
import { useWorkers } from '../hooks/useWorkers';
import { cn, formatCurrency } from '../lib/utils';
import { dayKey, dayToDate, paidEntries, payable, summarizeCrew, unmarkedDays, weekOf, workDayId } from '../lib/workers';
import { useAuthStore } from '../store/useAuthStore';

type Dialog = { kind: 'day'; date: string; workerId?: string } | { kind: 'worker' } | { kind: 'week' };

const shortDay = (key: string) => format(dayToDate(key), 'EEE d', { locale: es });

export default function Workers() {
  const navigate = useNavigate();
  const canEdit = useAuthStore((state) => state.user?.role !== 'collaborator');
  const { transactions, users, projects, loading: dataLoading } = useDashboardData();
  const { workers, workDays, loading, failed } = useWorkers();

  const today = dayKey(new Date());
  const [monday, setMonday] = useState(() => weekOf(new Date())[0]);
  const [weekend, setWeekend] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const crew = useMemo(() => summarizeCrew(workers, workDays, transactions), [workers, workDays, transactions]);
  const daysById = useMemo(() => new Map(workDays.map((d) => [d.id, d])), [workDays]);
  const active = crew.workers.filter((s) => s.worker.active);
  const inactive = crew.workers.filter((s) => !s.worker.active);
  const canPay = payable(crew.workers).length > 0;
  const missing = active.map((s) => ({ worker: s.worker, dates: unmarkedDays(s.worker, workDays) })).filter((m) => m.dates.length > 0);

  const fullWeek = weekOf(dayToDate(monday));
  const isCurrentWeek = fullWeek.includes(today);
  // Sábado y domingo solo si hacen falta: así las casillas quedan grandes
  const needsWeekend = fullWeek.slice(5).some((date) => date === today || active.some((s) => daysById.has(workDayId(s.worker.id, date))));
  const week = weekend || needsWeekend ? fullWeek : fullWeek.slice(0, 5);
  const columns = { gridTemplateColumns: `minmax(0, 1fr) repeat(${week.length}, ${week.length === 7 ? 34 : 42}px)` };

  const moveWeek = (weeks: number) => setMonday(dayKey(addDays(dayToDate(monday), weeks * 7)));
  const openWorker = (id: string, paint = false) => navigate(`/obra/trabajadores/${id}${paint ? '?marcar=1' : ''}`);
  const closeDialog = () => setDialog(null);
  const sheetWorkers = dialog?.kind === 'day'
    ? active.map((s) => s.worker).filter((w) => !dialog.workerId || w.id === dialog.workerId)
    : [];

  return (
    <div className="min-h-screen bg-gray-50 pb-24 font-sans">
      <PageHeader title="Trabajadores" subtitle="Quién vino, cuánto se debe y cuánto se ha pagado" fallback="/obra" />

      <div className="px-4 lg:px-8 pt-4 lg:pt-6 max-w-3xl mx-auto space-y-4">
        {failed ? (
          <p className="text-center text-sm text-red-600 py-12">No se pudieron cargar los trabajadores. Revisa tu conexión y vuelve a intentarlo.</p>
        ) : loading || dataLoading ? (
          <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-orange-600" /></div>
        ) : (
          <>
            <div className="rounded-2xl p-4 text-white shadow-lg bg-orange-700 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm">Les debemos en total</p>
                <p className="text-2xl font-bold tracking-tight tabular-nums">{formatCurrency(crew.totalOwed)}</p>
                <p className="text-xs">{crew.owedCount === 0 ? 'Todos están al día' : `${crew.owedCount} ${crew.owedCount === 1 ? 'trabajador' : 'trabajadores'}`}</p>
              </div>
              <button onClick={() => navigate('/obra/trabajadores/resumen')} className="min-h-11 px-3 bg-white/20 rounded-xl text-sm font-semibold flex items-center gap-2 flex-shrink-0">
                <BarChart3 className="w-4 h-4" /> Lo pagado
              </button>
            </div>

            {canEdit && (active.length > 0 || canPay) && (
              <div className="flex gap-2">
                {active.length > 0 && (
                  <button onClick={() => setDialog({ kind: 'day', date: today })} className="flex-1 min-h-[52px] py-3 bg-orange-600 text-white rounded-xl font-bold shadow-md active:scale-[0.98] transition-all flex items-center justify-center gap-2">
                    <ClipboardCheck className="w-5 h-5" /> {canPay ? 'Anotar hoy' : 'Anotar quién vino hoy'}
                  </button>
                )}
                {canPay && (
                  <button onClick={() => setDialog({ kind: 'week' })} className="flex-1 min-h-[52px] py-3 bg-emerald-700 text-white rounded-xl font-bold shadow-md active:scale-[0.98] transition-all flex items-center justify-center gap-2">
                    <HandCoins className="w-5 h-5" /> Pagar semana
                  </button>
                )}
              </div>
            )}

            {active.length > 0 && (
              <>

                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                  <div className="flex items-center justify-between border-b border-gray-100">
                    <button onClick={() => moveWeek(-1)} aria-label="Semana anterior" className="p-3.5 text-gray-600"><ChevronLeft className="w-5 h-5" /></button>
                    <div className="text-center">
                      <p className="text-sm font-bold text-gray-900">{format(dayToDate(fullWeek[0]), 'd MMM', { locale: es })} – {format(dayToDate(fullWeek[6]), 'd MMM yyyy', { locale: es })}</p>
                      {isCurrentWeek
                        ? <p className="text-xs text-gray-500">Esta semana</p>
                        : <button onClick={() => setMonday(weekOf(new Date())[0])} className="text-xs font-semibold text-orange-700 px-3 py-1">Volver a esta semana</button>}
                    </div>
                    <button onClick={() => moveWeek(1)} disabled={isCurrentWeek} aria-label="Semana siguiente" className="p-3.5 text-gray-600 disabled:opacity-30"><ChevronRight className="w-5 h-5" /></button>
                  </div>

                  <div className="px-3 pb-1">
                    <div className="grid items-center py-2" style={columns}>
                      <span className="text-xs text-gray-500">{canEdit ? 'Anotar a todos:' : ''}</span>
                      {week.map((date) => (
                        <button
                          key={date}
                          disabled={!canEdit || date > today}
                          onClick={() => setDialog({ kind: 'day', date })}
                          aria-label={`Anotar a todos el ${shortDay(date)}`}
                          className={cn('mx-0.5 min-h-11 rounded-lg text-xs font-bold flex flex-col items-center justify-center disabled:opacity-40', date === today ? 'bg-orange-100 text-orange-800' : 'bg-gray-100 text-gray-700')}
                        >
                          <span>{format(dayToDate(date), 'EEEEE', { locale: es }).toUpperCase()}</span>
                          <span className="font-medium">{Number(date.slice(8))}</span>
                        </button>
                      ))}
                    </div>

                    {active.map((s) => {
                      const { worker, balance } = s;
                      const isPaid = worker.kind === 'paid';
                      const pending = missing.find((m) => m.worker.id === worker.id)?.dates ?? [];
                      return (
                        <div key={worker.id} className="grid items-center border-t border-gray-100 py-1" style={columns}>
                          <button onClick={() => openWorker(worker.id)} className="min-h-[52px] min-w-0 pr-1 flex items-center gap-0.5 text-left">
                            <span className="min-w-0">
                              <span className="block font-bold text-sm text-gray-900 truncate">{worker.name}</span>
                              <span className={cn('block text-xs font-semibold tabular-nums truncate', balance === 0 ? 'text-emerald-700' : isPaid && balance > 0 ? 'text-amber-700' : 'text-blue-700')}>
                                {balance === 0 ? 'Al día' : formatCurrency(Math.abs(balance))}
                              </span>
                              {balance !== 0 && (!isPaid || balance < 0) && (
                                <span className="block text-[11px] leading-tight text-gray-500">{isPaid ? 'adelantado' : 'por aportar'}</span>
                              )}
                            </span>
                            <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                          </button>
                          {week.map((date) => {
                            const day = daysById.get(workDayId(worker.id, date));
                            const label = !day ? (pending.includes(date) ? 'falta anotar' : 'sin anotar') : day.status === 'absent' ? 'no vino' : day.status === 'half' ? 'medio día' : 'vino';
                            return (
                              <button
                                key={date}
                                disabled={!canEdit || date > today}
                                onClick={() => setDialog({ kind: 'day', date, workerId: worker.id })}
                                aria-label={`${worker.name}, ${shortDay(date)}: ${label}`}
                                className="min-h-11 flex items-center justify-center"
                              >
                                <DayMark day={day} owed={!!day && s.owedDays.some((d) => d.id === day.id)} missing={pending.includes(date)} className={week.length === 7 ? 'w-[30px] h-9' : undefined} />
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                    {!needsWeekend && (
                      <button onClick={() => setWeekend(!weekend)} className="min-h-11 w-full border-t border-gray-100 text-xs font-semibold text-gray-600">
                        {weekend ? 'Ocultar sábado y domingo' : 'Ver sábado y domingo'}
                      </button>
                    )}
                  </div>
                </div>

                {canEdit && <p className="text-sm text-gray-700 px-1">Toca una casilla para anotar a esa persona ese día, o su nombre para ver sus pagos.</p>}
                <DayLegend />

                {canEdit && missing.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3">
                    <p className="text-sm font-semibold text-amber-900">Días sin anotar</p>
                    <div className="flex flex-wrap gap-2 mt-2">
                      {missing.map(({ worker, dates }) => (
                        <button key={worker.id} onClick={() => openWorker(worker.id, true)} className="min-h-11 px-3 bg-white border border-amber-300 rounded-xl text-sm text-amber-900">
                          <strong>{worker.name}</strong>: {dates.length === 1 ? shortDay(dates[0]) : `${dates.length} días`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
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
                <button onClick={() => setShowInactive(!showInactive)} aria-expanded={showInactive} className="min-h-11 w-full flex items-center justify-between px-1 text-sm font-bold text-gray-600">
                  Ya no trabajan ({inactive.length})
                  <ChevronDown className={cn('w-4 h-4 transition-transform', showInactive && 'rotate-180')} />
                </button>
                {showInactive && (
                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 divide-y divide-gray-100">
                    {inactive.map((s) => (
                      <button key={s.worker.id} onClick={() => openWorker(s.worker.id)} className="w-full min-h-[52px] px-4 py-2 flex items-center gap-3 text-left">
                        <span className="flex-1 min-w-0">
                          <span className="block font-semibold text-gray-900 truncate">{s.worker.name}</span>
                          {s.balance !== 0 && <span className="block text-xs text-amber-700">{s.balance > 0 ? 'Quedó pendiente' : 'Se fue con un adelanto de'} {formatCurrency(Math.abs(s.balance))}</span>}
                        </span>
                        <span className="text-sm text-gray-600 tabular-nums">{formatCurrency(paidEntries(s).reduce((sum, e) => sum + e.amount, 0))}</span>
                        <ChevronRight className="w-4 h-4 text-gray-400" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {dialog?.kind === 'day' && <AttendanceSheet date={dialog.date} workers={sheetWorkers} workDays={workDays} projects={projects} onClose={closeDialog} />}
      {dialog?.kind === 'week' && <PayWeekSheet summaries={crew.workers} workDays={workDays} onClose={closeDialog} />}
      {dialog?.kind === 'worker' && <WorkerForm workers={workers} workDays={workDays} users={users} onClose={closeDialog} />}
    </div>
  );
}
