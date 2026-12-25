import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, HardHat } from 'lucide-react';
import { useWorkers } from '../../hooks/useWorkers';
import { formatCurrency } from '../../lib/utils';
import { dayKey, summarizeCrew, workDayId } from '../../lib/workers';
import type { Transaction } from '../../types';

/** Acceso a Trabajadores con lo del día. Va en Inicio y en Obra */
export default function WorkersCard({ transactions }: { transactions: Transaction[] }) {
  const navigate = useNavigate();
  const { workers, workDays, loading } = useWorkers();
  const crew = useMemo(() => summarizeCrew(workers, workDays, transactions), [workers, workDays, transactions]);

  const now = new Date();
  const isWeekend = now.getDay() === 0 || now.getDay() === 6;
  const today = workers.filter((w) => w.active).map((w) => workDays.find((d) => d.id === workDayId(w.id, dayKey(now)))?.status);
  const came = today.filter((s) => s === 'full' || s === 'half').length;
  const unmarked = today.filter((s) => !s).length;
  const todayText = today.length === 0 ? 'Quién vino, pagos y adelantos'
    : unmarked === 0 ? `Hoy ${came === 1 ? 'vino 1' : `vinieron ${came}`} de ${today.length}`
    : isWeekend && came === 0 ? 'Quién vino, pagos y adelantos'
    : unmarked === today.length ? 'Falta anotar quién vino hoy'
    : `Hoy falta anotar a ${unmarked}`;

  return (
    <button
      onClick={() => navigate('/obra/trabajadores')}
      className="w-full bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex items-center gap-3 text-left active:scale-[0.99] transition-transform"
    >
      <span className="w-11 h-11 rounded-xl bg-orange-100 flex items-center justify-center flex-shrink-0">
        <HardHat className="w-6 h-6 text-orange-600" />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block font-bold text-gray-900">Trabajadores</span>
        <span className="block text-xs text-gray-600">{loading ? 'Cargando...' : todayText}</span>
      </span>
      {crew.totalOwed > 0 && (
        <span className="text-right flex-shrink-0">
          <span className="block text-xs text-gray-500">{now.getDay() === 5 ? 'Hoy toca pagar' : 'Les debemos'}</span>
          <span className="block font-bold text-amber-700 tabular-nums">{formatCurrency(crew.totalOwed)}</span>
        </span>
      )}
      <ChevronRight className="w-5 h-5 text-gray-400 flex-shrink-0" />
    </button>
  );
}
