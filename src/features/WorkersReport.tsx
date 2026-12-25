import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { addMonths, format } from 'date-fns';
import { es } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import PageHeader from '../components/workers/PageHeader';
import { chipClass } from '../components/workers/Sheet';
import { useDashboardData } from '../hooks/useDashboardData';
import { useWorkers } from '../hooks/useWorkers';
import { formatCurrency } from '../lib/utils';
import { dayToDate, paidInPeriod, summarizeCrew } from '../lib/workers';

type Scope = 'month' | 'year' | 'all';

export default function WorkersReport() {
  const navigate = useNavigate();
  const { transactions, loading: dataLoading } = useDashboardData();
  const { workers, workDays, loading, failed } = useWorkers();
  const thisMonth = format(new Date(), 'yyyy-MM');
  const [scope, setScope] = useState<Scope>('month');
  const [month, setMonth] = useState(thisMonth);

  useEffect(() => { window.scrollTo(0, 0); }, []);

  const crew = useMemo(() => summarizeCrew(workers, workDays, transactions), [workers, workDays, transactions]);
  const period = scope === 'all' ? '' : scope === 'year' ? month.slice(0, 4) : month;
  const rows = useMemo(() => paidInPeriod(crew.workers, period), [crew, period]);
  const sum = (list: typeof rows) => list.reduce((s, r) => s + r.total, 0);
  const contributed = sum(rows.filter((r) => r.worker.kind === 'contribution'));
  const highest = Math.max(1, ...rows.map((r) => r.total));

  const step = scope === 'year' ? 12 : 1;
  const move = (n: number) => {
    const next = format(addMonths(dayToDate(`${month}-01`), n * step), 'yyyy-MM');
    setMonth(next > thisMonth ? thisMonth : next);
  };
  const isLast = scope === 'year' ? month.slice(0, 4) === thisMonth.slice(0, 4) : month === thisMonth;
  const title = scope === 'all' ? 'Desde el principio' : scope === 'year' ? `Año ${period}` : format(dayToDate(`${month}-01`), 'MMMM yyyy', { locale: es });

  return (
    <div className="min-h-screen bg-gray-50 pb-24 font-sans">
      <PageHeader title="Lo pagado a trabajadores" subtitle="Por mes, por año o en total" fallback="/obra/trabajadores" />
      <div className="px-4 lg:px-8 pt-4 lg:pt-6 max-w-3xl mx-auto space-y-4">
        {failed ? (
          <p className="text-center text-sm text-red-600 py-12">No se pudo cargar. Revisa tu conexión y vuelve a intentarlo.</p>
        ) : loading || dataLoading ? (
          <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-orange-600" /></div>
        ) : (
          <>
            <div className="flex gap-2">
              {([['month', 'Mes'], ['year', 'Año'], ['all', 'Todo']] as const).map(([id, label]) => (
                <button key={id} aria-pressed={scope === id} onClick={() => setScope(id)} className={`flex-1 ${chipClass(scope === id)}`}>{label}</button>
              ))}
            </div>
            <section className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
              <div className="flex items-center justify-between">
                {scope !== 'all' && <button onClick={() => move(-1)} aria-label="Anterior" className="p-3 -ml-2 text-gray-600"><ChevronLeft className="w-5 h-5" /></button>}
                <div className="text-center flex-1">
                  <p className="text-sm text-gray-600 first-letter:uppercase">{title}</p>
                  <p className="text-2xl font-bold text-gray-900 tabular-nums">{formatCurrency(sum(rows))}</p>
                </div>
                {scope !== 'all' && <button onClick={() => move(1)} disabled={isLast} aria-label="Siguiente" className="p-3 -mr-2 text-gray-600 disabled:opacity-30"><ChevronRight className="w-5 h-5" /></button>}
              </div>
              {contributed > 0 && (
                <p className="text-xs text-gray-600 text-center mt-1">
                  {formatCurrency(sum(rows) - contributed)} pagados con plata y {formatCurrency(contributed)} aportados con trabajo
                </p>
              )}
              <div className="mt-3">
                {rows.length === 0 && <p className="text-sm text-gray-500 text-center py-6">No hay pagos en este periodo.</p>}
                {rows.map(({ worker, total }) => (
                  <button key={worker.id} onClick={() => navigate(`/obra/trabajadores/${worker.id}`)} className="w-full py-2.5 border-t border-gray-100 text-left">
                    <span className="flex items-center justify-between gap-2 text-sm">
                      <span className="text-gray-800 font-medium truncate">{worker.name}{worker.kind === 'contribution' && <span className="text-gray-500 font-normal"> · como aporte</span>}</span>
                      <span className="flex items-center gap-1 font-bold tabular-nums">{formatCurrency(total)}<ChevronRight className="w-4 h-4 text-gray-400" /></span>
                    </span>
                    <span className="block h-2 mt-1.5 bg-gray-100 rounded-full overflow-hidden"><span className={`block h-full rounded-full ${worker.kind === 'contribution' ? 'bg-blue-500' : 'bg-orange-500'}`} style={{ width: `${(total / highest) * 100}%` }} /></span>
                  </button>
                ))}
              </div>
            </section>
            <p className="text-xs text-gray-500 px-1 leading-relaxed">Cada pago cuenta en el mes en que se entregó, igual que en Movimientos. Los trabajos por contrato y los pagos sin trabajador asignado no están aquí.</p>
          </>
        )}
      </div>
    </div>
  );
}
