import { useMemo } from 'react';
import { Users } from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import { cn, formatCurrency } from '../lib/utils';
import { computeProjectQuota } from '../lib/projectQuota';
import type { Project, Transaction, User } from '../types';

interface ProjectQuotaCardProps {
  project: Project;
  transactions: Transaction[];
  users: User[];
  projects: Project[];
}

// Cuánto le corresponde a cada integrante del proyecto, cuánto ha dado y cuánto le falta.
// Lo dado se deduce de lo gastado en cada proyecto (ver computeProjectQuota).
export default function ProjectQuotaCard({ project, transactions, users, projects }: ProjectQuotaCardProps) {
  const currentUserId = useAuthStore((state) => state.user?.id);
  const quota = useMemo(() => computeProjectQuota(project, transactions, users, projects), [project, transactions, users, projects]);
  const { participants } = quota;
  if (participants.length === 0) return null;

  const percent = quota.base > 0 ? Math.min(100, (quota.totalGiven / quota.base) * 100) : 0;
  const missing = Math.max(0, quota.base - quota.totalGiven);

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
      <div className="flex items-start gap-2 mb-3">
        <Users className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
        <div className="min-w-0">
          <h3 className="font-bold text-gray-800">Aportes por integrante</h3>
          <p className="text-xs text-gray-500">
            {quota.baseIsBudget ? 'Presupuesto' : project.status === 'completed' ? 'Costo final' : 'Gastado hasta hoy'} de {formatCurrency(quota.base)} entre {participants.length}
            {' '}· {formatCurrency(participants[0].expected)} cada uno
          </p>
        </div>
      </div>

      {quota.ambiguous && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-xl p-3 mb-3 leading-relaxed">
          Hay más de un proyecto con cuota activo, así que no se puede saber a cuál va lo que sobra de cada aporte. Deja activo solo el principal (los demás en pausa o terminados) para que estas cifras sean exactas.
        </p>
      )}

      {/* Avance del proyecto completo */}
      <div className="bg-gray-50 rounded-xl p-3 mb-3">
        <div className="flex justify-between items-end gap-2 text-sm">
          <span className="text-gray-600">Aportado al proyecto</span>
          <span className="font-bold text-gray-900 tabular-nums">{formatCurrency(quota.totalGiven)}</span>
        </div>
        <div className="h-2 bg-gray-200 rounded-full overflow-hidden mt-2">
          <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${percent}%` }} />
        </div>
        <p className="text-xs text-gray-500 mt-1.5">
          {missing > 0 ? `Faltan ${formatCurrency(missing)} para completar` : 'Presupuesto completo'} · gastado {formatCurrency(quota.spent)}
        </p>
      </div>

      <div className="space-y-2">
        {participants.map((p) => {
          const pct = p.expected > 0 ? Math.min(100, (p.given / p.expected) * 100) : 0;
          return (
            <div
              key={p.userId}
              className={cn('p-3 rounded-xl border', p.userId === currentUserId ? 'bg-blue-50/50 border-blue-200' : 'bg-white border-gray-100')}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-gray-900 truncate">
                  {p.name}{p.userId === currentUserId && ' (Tú)'}
                </p>
                <span className={cn('text-xs font-bold px-2 py-0.5 rounded-full flex-shrink-0',
                  p.remaining > 0 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700')}>
                  {p.remaining > 0 ? `Le falta ${formatCurrency(p.remaining)}` : p.surplus > 0 ? `A favor ${formatCurrency(p.surplus)}` : 'Completo'}
                </span>
              </div>
              <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden mt-2">
                <div className={cn('h-full rounded-full', p.remaining > 0 ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${pct}%` }} />
              </div>
              <p className="text-xs text-gray-500 mt-1 tabular-nums">
                Ha dado {formatCurrency(p.given)} de {formatCurrency(p.expected)} · {pct.toFixed(0)}%
              </p>
            </div>
          );
        })}
      </div>

      {quota.othersGiven > 0 && (
        <p className="text-xs text-gray-500 mt-3">
          Otros aportes (colaboradores): <span className="font-semibold text-gray-700">{formatCurrency(quota.othersGiven)}</span>. Ayudan a completar el proyecto, pero no reducen la cuota de nadie.
        </p>
      )}
      <p className="text-xs text-gray-400 mt-3 leading-relaxed">
        {quota.isPrincipal
          ? 'Ha dado = todo lo que aportó, menos su parte de lo que costaron los demás proyectos.'
          : 'Cada integrante cubre su parte de lo que costó con lo que ha aportado a la caja.'}
      </p>
    </div>
  );
}
