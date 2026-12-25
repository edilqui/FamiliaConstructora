import { useState, useMemo, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2, HardHat, Plus, Users, ChevronDown, ChevronUp, Edit2, Trash2,
  CheckCircle2, Clock, Circle, X, Loader2, AlertTriangle, TrendingUp,
  DollarSign, PauseCircle, LayoutList, ChevronRight, CalendarDays, BookOpen, Calculator, Gauge,
} from 'lucide-react';
import { useModalHistory } from '../hooks/useModalHistory';
import { useAuthStore } from '../store/useAuthStore';
import { toast } from '../store/useToastStore';
import AmountInput from '../components/AmountInput';
import ScheduleView from '../components/ScheduleView';
import ActionSheet, { MoreButton } from '../components/ActionSheet';
import { useConstructionData } from '../hooks/useConstructionData';
import { useDashboardData } from '../hooks/useDashboardData';
import {
  createStage, updateStage, deleteStage, getNextStageOrder,
} from '../services/stageService';
import {
  createActivity, updateActivity, deleteActivity, getNextActivityOrder,
} from '../services/activityService';
import { formatCurrency, cn } from '../lib/utils';
import { CHART_BLUE, CHART_ORANGE } from '../components/TapChart';
import { useScrollAwareHeader } from '../hooks/useScrollAwareHeader';
import type { Stage, Activity, StageStatus, ActivityStatus } from '../types';

// ── helpers ────────────────────────────────────────────────────────────────

const STAGE_STATUS_CONFIG: Record<StageStatus, { label: string; color: string; Icon: React.ComponentType<{ className?: string }> }> = {
  pending:     { label: 'Pendiente',   color: 'bg-gray-100 text-gray-600',   Icon: Circle       },
  in_progress: { label: 'En progreso', color: 'bg-blue-100 text-blue-700',   Icon: Clock        },
  completed:   { label: 'Completada',  color: 'bg-green-100 text-green-700', Icon: CheckCircle2 },
  paused:      { label: 'Pausada',     color: 'bg-yellow-100 text-yellow-700', Icon: PauseCircle },
};

const ACTIVITY_STATUS_CONFIG: Record<ActivityStatus, { label: string; color: string; Icon: React.ComponentType<{ className?: string }> }> = {
  pending:     { label: 'Pendiente',   color: 'bg-gray-100 text-gray-600',   Icon: Circle       },
  in_progress: { label: 'En progreso', color: 'bg-blue-100 text-blue-700',   Icon: Clock        },
  completed:   { label: 'Completada',  color: 'bg-green-100 text-green-700', Icon: CheckCircle2 },
};

function StatusBadge({ status, type }: { status: StageStatus | ActivityStatus; type: 'stage' | 'activity' }) {
  const cfg = type === 'stage'
    ? STAGE_STATUS_CONFIG[status as StageStatus]
    : ACTIVITY_STATUS_CONFIG[status as ActivityStatus];
  const Icon = cfg.Icon;
  return (
    <span className={cn('inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap flex-shrink-0', cfg.color)}>
      <Icon className="w-3 h-3" />
      {cfg.label}
    </span>
  );
}

function ProgressBar({ value, max, color = 'bg-orange-500' }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min((value / max) * 100, 100) : 0;
  const overBudget = max > 0 && value > max;
  return (
    <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
      <div
        className={cn('h-2 rounded-full transition-all duration-500', overBudget ? 'bg-red-500' : color)}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

// ── types ───────────────────────────────────────────────────────────────────

type ActiveTab = 'gestion' | 'progreso' | 'cronograma';

interface StageFormData {
  name: string;
  projectId: string;
  estimatedBudget: string;
  status: StageStatus;
}

interface ActivityFormData {
  name: string;
  estimatedBudget: string;
  status: ActivityStatus;
  progressPercent: string;
  plannedStart: string;
  plannedEnd: string;
}

const defaultStageForm = (): StageFormData => ({ name: '', projectId: '', estimatedBudget: '', status: 'pending' });
const defaultActivityForm = (): ActivityFormData => ({ name: '', estimatedBudget: '', status: 'pending', progressPercent: '0', plannedStart: '', plannedEnd: '' });

// ── main component ──────────────────────────────────────────────────────────

export default function ConstructionManager() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const canEdit = user?.role !== 'collaborator';
  const { stages, activities, loading } = useConstructionData();
  const { projects, transactions, loading: dataLoading } = useDashboardData();

  const [activeTab, setActiveTab] = useState<ActiveTab>('gestion');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [expandedStageIds, setExpandedStageIds] = useState<Set<string>>(new Set());

  // Stage modal
  const [showStageModal, setShowStageModal] = useState(false);
  const [editingStage, setEditingStage] = useState<Stage | null>(null);
  const [stageForm, setStageForm] = useState<StageFormData>(defaultStageForm());
  const [stageError, setStageError] = useState('');
  const [stageSaving, setStageSaving] = useState(false);

  // Activity modal
  const [showActivityModal, setShowActivityModal] = useState(false);
  const [editingActivity, setEditingActivity] = useState<Activity | null>(null);
  const [activityForm, setActivityForm] = useState<ActivityFormData>(defaultActivityForm());
  const [activityStageId, setActivityStageId] = useState('');
  const [activityError, setActivityError] = useState('');
  const [activitySaving, setActivitySaving] = useState(false);

  // Delete confirm
  const [deletingStageId, setDeletingStageId] = useState<string | null>(null);
  const [deletingActivityId, setDeletingActivityId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleteLoading, setDeleteLoading] = useState(false);

  // El atrás del sistema cierra los modales en lugar de salir de la pantalla
  const [menuStage, setMenuStage] = useState<Stage | null>(null);
  const [menuActivity, setMenuActivity] = useState<Activity | null>(null);
  const [progressActivity, setProgressActivity] = useState<Activity | null>(null);
  const [progressValue, setProgressValue] = useState(0);
  const [progressSaving, setProgressSaving] = useState(false);
  useModalHistory(progressActivity !== null, () => setProgressActivity(null));
  useModalHistory(showStageModal, () => setShowStageModal(false));
  useModalHistory(showActivityModal, () => setShowActivityModal(false));
  useModalHistory(deletingStageId !== null, () => setDeletingStageId(null));
  useModalHistory(deletingActivityId !== null, () => setDeletingActivityId(null));

  // ── derived data ──────────────────────────────────────────────────────────

  const spentByActivity = useMemo(() => {
    const map = new Map<string, number>();
    transactions.forEach((t) => {
      if (t.type === 'expense' && t.activityId) {
        map.set(t.activityId, (map.get(t.activityId) ?? 0) + t.amount);
      }
    });
    return map;
  }, [transactions]);

  const spentByStage = useMemo(() => {
    const map = new Map<string, number>();
    transactions.forEach((t) => {
      if (t.type === 'expense' && t.stageId) {
        map.set(t.stageId, (map.get(t.stageId) ?? 0) + t.amount);
      }
    });
    return map;
  }, [transactions]);

  const filteredStages = useMemo(
    () => selectedProjectId ? stages.filter((s) => s.projectId === selectedProjectId) : stages,
    [stages, selectedProjectId],
  );

  const activeProjects = useMemo(
    () => projects.filter((p) => p.status === 'active' || p.status === 'paused'),
    [projects],
  );

  // ── handlers: stage ───────────────────────────────────────────────────────

  const openNewStage = () => {
    setEditingStage(null);
    setStageForm({ ...defaultStageForm(), projectId: selectedProjectId });
    setStageError('');
    setShowStageModal(true);
  };

  const openEditStage = (stage: Stage) => {
    setEditingStage(stage);
    setStageForm({
      name: stage.name,
      projectId: stage.projectId,
      estimatedBudget: stage.estimatedBudget > 0 ? String(Math.round(stage.estimatedBudget)) : '',
      status: stage.status,
    });
    setStageError('');
    setShowStageModal(true);
  };

  const handleSaveStage = async (e: FormEvent) => {
    e.preventDefault();
    setStageError('');
    if (!stageForm.name.trim()) return setStageError('El nombre es requerido.');
    if (!stageForm.projectId) return setStageError('Selecciona un proyecto.');
    setStageSaving(true);
    try {
      const budget = parseFloat(stageForm.estimatedBudget) || 0;
      if (editingStage) {
        await updateStage(editingStage.id, {
          name: stageForm.name.trim(),
          projectId: stageForm.projectId,
          estimatedBudget: budget,
          status: stageForm.status,
          completedAt: stageForm.status === 'completed' ? new Date() : null,
        }, user ? { name: stageForm.name.trim(), from: editingStage.estimatedBudget ?? 0, actor: user } : undefined);
      } else {
        const order = await getNextStageOrder();
        await createStage({
          name: stageForm.name.trim(),
          projectId: stageForm.projectId,
          estimatedBudget: budget,
          status: stageForm.status,
          order,
        });
      }
      toast(editingStage ? 'Etapa actualizada' : 'Etapa creada');
      setShowStageModal(false);
    } catch {
      setStageError('Error al guardar. Intenta nuevamente.');
    } finally {
      setStageSaving(false);
    }
  };

  const handleDeleteStage = async (stageId: string) => {
    setDeleteError('');
    setDeleteLoading(true);
    try {
      const result = await deleteStage(stageId);
      if (!result.success) {
        setDeleteError(result.message);
      } else {
        toast('Etapa eliminada');
        setDeletingStageId(null);
      }
    } finally {
      setDeleteLoading(false);
    }
  };

  // ── handlers: activity ────────────────────────────────────────────────────

  const openNewActivity = (stageId: string) => {
    setEditingActivity(null);
    setActivityStageId(stageId);
    setActivityForm(defaultActivityForm());
    setActivityError('');
    setShowActivityModal(true);
  };

  const openEditActivity = (activity: Activity) => {
    setEditingActivity(activity);
    setActivityStageId(activity.stageId);
    setActivityForm({
      name: activity.name,
      estimatedBudget: activity.estimatedBudget > 0 ? String(Math.round(activity.estimatedBudget)) : '',
      status: activity.status,
      progressPercent: activity.progressPercent.toString(),
      plannedStart: activity.plannedStart ?? '',
      plannedEnd: activity.plannedEnd ?? '',
    });
    setActivityError('');
    setShowActivityModal(true);
  };

  const handleSaveActivity = async (e: FormEvent) => {
    e.preventDefault();
    setActivityError('');
    if (!activityForm.name.trim()) return setActivityError('El nombre es requerido.');
    if (!activityForm.plannedStart !== !activityForm.plannedEnd) return setActivityError('Indica inicio y fin, o deja ambas fechas vacías.');
    if (activityForm.plannedEnd < activityForm.plannedStart) return setActivityError('El fin no puede ser antes del inicio.');
    setActivitySaving(true);
    try {
      const budget = parseFloat(activityForm.estimatedBudget) || 0;
      const progress = Math.min(100, Math.max(0, parseInt(activityForm.progressPercent) || 0));
      const stage = stages.find((s) => s.id === activityStageId);
      if (editingActivity) {
        await updateActivity(editingActivity.id, {
          name: activityForm.name.trim(),
          estimatedBudget: budget,
          status: activityForm.status,
          progressPercent: progress,
          plannedStart: activityForm.plannedStart || null,
          plannedEnd: activityForm.plannedEnd || null,
          completedAt: activityForm.status === 'completed' ? new Date() : null,
        }, user ? { name: activityForm.name.trim(), from: editingActivity.estimatedBudget ?? 0, actor: user } : undefined);
      } else {
        const order = await getNextActivityOrder(activityStageId);
        await createActivity({
          name: activityForm.name.trim(),
          stageId: activityStageId,
          projectId: stage?.projectId ?? '',
          estimatedBudget: budget,
          status: activityForm.status,
          progressPercent: progress,
          plannedStart: activityForm.plannedStart || null,
          plannedEnd: activityForm.plannedEnd || null,
          order,
        });
      }
      toast(editingActivity ? 'Actividad actualizada' : 'Actividad creada');
      setShowActivityModal(false);
    } catch {
      setActivityError('Error al guardar. Intenta nuevamente.');
    } finally {
      setActivitySaving(false);
    }
  };

  const handleDeleteActivity = async (activityId: string) => {
    setDeleteError('');
    setDeleteLoading(true);
    try {
      const result = await deleteActivity(activityId);
      if (!result.success) {
        setDeleteError(result.message);
      } else {
        toast('Actividad eliminada');
        setDeletingActivityId(null);
      }
    } finally {
      setDeleteLoading(false);
    }
  };

  const openProgress = (activity: Activity) => {
    setProgressValue(activity.progressPercent);
    setProgressActivity(activity);
  };

  const handleSaveProgress = async () => {
    if (!progressActivity) return;
    setProgressSaving(true);
    try {
      await updateActivity(progressActivity.id, { progressPercent: progressValue });
      toast('Avance actualizado');
      setProgressActivity(null);
    } catch {
      toast('No se pudo guardar el avance. Intenta nuevamente.');
    } finally {
      setProgressSaving(false);
    }
  };

  const toggleStage = (id: string) => {
    setExpandedStageIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  // ── render helpers ────────────────────────────────────────────────────────

  const renderStageCard = (stage: Stage) => {
    const stageActivities = activities.filter((a) => a.stageId === stage.id);
    const stageSpent = spentByStage.get(stage.id) ?? 0;
    const isExpanded = expandedStageIds.has(stage.id);
    const overBudget = stage.estimatedBudget > 0 && stageSpent > stage.estimatedBudget;
    const nearBudget = stage.estimatedBudget > 0 && !overBudget && stageSpent / stage.estimatedBudget >= 0.8;

    return (
      <div key={stage.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        {/* Stage header: toda la tarjeta abre o cierra las actividades */}
        <div className="relative">
          <button
            onClick={() => toggleStage(stage.id)}
            aria-expanded={isExpanded}
            className={cn('w-full p-4 text-left active:bg-gray-50 transition-colors', canEdit && 'pr-14')}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-orange-100 flex items-center justify-center flex-shrink-0">
                <Building2 className="w-4 h-4 text-orange-600" />
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-gray-900">{stage.name}</h3>
                <p className="text-xs text-gray-500">
                  {projects.find((p) => p.id === stage.projectId)?.name ?? ''}
                </p>
              </div>
            </div>
            <div className="mt-2"><StatusBadge status={stage.status} type="stage" /></div>
            <div className="mt-3 space-y-1.5">
              <div className="flex flex-wrap justify-between gap-x-3 text-xs text-gray-600">
                <span>Presupuesto: <span className="font-semibold text-gray-800">{formatCurrency(stage.estimatedBudget)}</span></span>
                <span className={cn('font-semibold', overBudget ? 'text-red-600' : nearBudget ? 'text-amber-700' : 'text-gray-800')}>
                  Gastado: {formatCurrency(stageSpent)}
                </span>
              </div>
              <ProgressBar value={stageSpent} max={stage.estimatedBudget} color={nearBudget ? 'bg-amber-500' : 'bg-orange-500'} />
              <div className={cn('text-right text-xs', overBudget ? 'text-red-600 font-semibold' : nearBudget ? 'text-amber-700 font-semibold' : 'text-gray-500')}>
                {stage.estimatedBudget > 0
                  ? `${Math.round((stageSpent / stage.estimatedBudget) * 100)}% del presupuesto${overBudget ? ' · excedido' : nearBudget ? ' · cerca del límite' : ''}`
                  : 'Sin presupuesto definido'}
              </div>
            </div>
            <div className="mt-2 flex items-center gap-1 text-sm font-medium text-gray-600">
              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              {stageActivities.length} actividad{stageActivities.length !== 1 ? 'es' : ''}
            </div>
          </button>
          {canEdit && (
            <MoreButton label={`Opciones de la etapa ${stage.name}`} onClick={() => setMenuStage(stage)} className="absolute top-2 right-2" />
          )}
        </div>

        {/* Activities (expanded) */}
        {isExpanded && (
          <div className="border-t border-gray-100">
            {stageActivities.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-4">Sin actividades.{canEdit && ' Agrega una.'}</p>
            ) : (
              <div className="divide-y divide-gray-50">
                {stageActivities.map((activity) => renderActivityRow(activity))}
              </div>
            )}
            {canEdit && (
              <div className="p-3">
                <button
                  onClick={() => openNewActivity(stage.id)}
                  className="w-full min-h-11 flex items-center justify-center gap-2 py-2.5 text-sm font-semibold text-orange-600 bg-orange-50 hover:bg-orange-100 rounded-xl transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Nueva Actividad
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderActivityRow = (activity: Activity) => {
    const spent = spentByActivity.get(activity.id) ?? 0;
    const overBudget = activity.estimatedBudget > 0 && spent > activity.estimatedBudget;

    return (
      <div key={activity.id} className="flex items-start">
        <button
          onClick={() => navigate(`/activity/${activity.id}`)}
          className="flex-1 min-w-0 pl-4 pr-1 py-3 text-left active:bg-gray-50 transition-colors"
        >
          <span className="flex items-center gap-1 text-sm font-semibold text-gray-800">
            <span className="min-w-0">{activity.name}</span>
            <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-600">
            <StatusBadge status={activity.status} type="activity" />
            Físico {activity.progressPercent}%
          </span>
          <span className="mt-2 flex justify-between gap-2 text-xs text-gray-600">
            <span>Gastado {formatCurrency(spent)}</span>
            <span className={cn(overBudget && 'text-red-600 font-semibold')}>de {formatCurrency(activity.estimatedBudget)}{overBudget && ' ⚠'}</span>
          </span>
          <span className="mt-1 block"><ProgressBar value={spent} max={activity.estimatedBudget} /></span>
        </button>
        {canEdit && (
          <MoreButton label={`Opciones de la actividad ${activity.name}`} onClick={() => setMenuActivity(activity)} className="mt-1 mr-1" />
        )}
      </div>
    );
  };

  // ── progress tab ──────────────────────────────────────────────────────────

  const renderProgressTab = () => {
    const totalEstimated = filteredStages.reduce((s, st) => s + st.estimatedBudget, 0);
    const totalSpent = filteredStages.reduce((s, st) => s + (spentByStage.get(st.id) ?? 0), 0);
    const completedStages = filteredStages.filter((s) => s.status === 'completed').length;
    const allActivities = filteredStages.flatMap((s) => activities.filter((a) => a.stageId === s.id));
    const completedActivities = allActivities.filter((a) => a.status === 'completed').length;
    const avgPhysical = allActivities.length > 0
      ? Math.round(allActivities.reduce((s, a) => s + a.progressPercent, 0) / allActivities.length)
      : 0;
    const spendVsProgress = filteredStages
      .filter((stage) => stage.estimatedBudget > 0 && stage.status !== 'completed')
      .map((stage) => {
        const stageActivities = activities.filter((a) => a.stageId === stage.id);
        const weight = stageActivities.reduce((s, a) => s + (a.estimatedBudget || 0), 0);
        const physical = stageActivities.length === 0 ? 0 : Math.round(weight > 0
          ? stageActivities.reduce((s, a) => s + a.progressPercent * (a.estimatedBudget || 0), 0) / weight
          : stageActivities.reduce((s, a) => s + a.progressPercent, 0) / stageActivities.length);
        return {
          id: stage.id,
          name: stage.name,
          physical,
          spentPct: Math.round(((spentByStage.get(stage.id) ?? 0) / stage.estimatedBudget) * 100),
        };
      })
      .sort((a, b) => (b.spentPct - b.physical) - (a.spentPct - a.physical));

    return (
      <div className="space-y-4">
        {/* Summary cards */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm">
            <div className="flex items-center gap-2 mb-1">
              <DollarSign className="w-4 h-4 text-orange-500" />
              <span className="text-xs font-bold text-gray-500 uppercase">Presupuesto</span>
            </div>
            <p className="text-lg font-bold text-gray-900">{formatCurrency(totalEstimated)}</p>
            <p className="text-xs text-gray-400 mt-0.5">Gastado: {formatCurrency(totalSpent)}</p>
          </div>
          <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm">
            <div className="flex items-center gap-2 mb-1">
              <TrendingUp className="w-4 h-4 text-blue-500" />
              <span className="text-xs font-bold text-gray-500 uppercase">Avance físico</span>
            </div>
            <p className="text-lg font-bold text-gray-900">{avgPhysical}%</p>
            <p className="text-xs text-gray-400 mt-0.5">Promedio actividades</p>
          </div>
          <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm">
            <div className="flex items-center gap-2 mb-1">
              <Building2 className="w-4 h-4 text-green-500" />
              <span className="text-xs font-bold text-gray-500 uppercase">Etapas</span>
            </div>
            <p className="text-lg font-bold text-gray-900">{completedStages}/{filteredStages.length}</p>
            <p className="text-xs text-gray-400 mt-0.5">Completadas</p>
          </div>
          <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm">
            <div className="flex items-center gap-2 mb-1">
              <HardHat className="w-4 h-4 text-purple-500" />
              <span className="text-xs font-bold text-gray-500 uppercase">Actividades</span>
            </div>
            <p className="text-lg font-bold text-gray-900">{completedActivities}/{allActivities.length}</p>
            <p className="text-xs text-gray-400 mt-0.5">Completadas</p>
          </div>
        </div>

        {/* Overall budget bar */}
        <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm">
          <div className="flex justify-between text-sm font-medium text-gray-700 mb-2">
            <span>Presupuesto total usado</span>
            <span className={cn(totalSpent > totalEstimated ? 'text-red-600' : 'text-gray-900')}>
              {totalEstimated > 0 ? `${Math.round((totalSpent / totalEstimated) * 100)}%` : '—'}
            </span>
          </div>
          <ProgressBar value={totalSpent} max={totalEstimated} />
          <div className="flex justify-between text-xs text-gray-400 mt-1">
            <span>{formatCurrency(totalSpent)} gastado</span>
            <span>{formatCurrency(Math.max(0, totalEstimated - totalSpent))} restante</span>
          </div>
        </div>

        {/* Gasto contra avance físico: el avance pesa según el presupuesto de cada actividad */}
        {spendVsProgress.length > 0 && (
          <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm">
            <h3 className="font-bold text-gray-800">¿Gastamos más de lo que avanzamos?</h3>
            <p className="text-xs text-gray-500 mb-1">Comparación por etapa con presupuesto, sin las completadas.</p>
            <div className="flex gap-4 text-xs text-gray-600 mb-3">
              <span className="flex items-center gap-1.5"><span className="w-3 h-1 rounded-full" style={{ backgroundColor: CHART_ORANGE }} /> Gasto</span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-1 rounded-full" style={{ backgroundColor: CHART_BLUE }} /> Avance físico</span>
            </div>
            <div className="space-y-4">
              {spendVsProgress.map((row) => (
                <div key={row.id}>
                  <div className="flex justify-between gap-2 text-sm mb-1">
                    <span className="font-medium text-gray-800 min-w-0">{row.name}</span>
                    <span className="text-xs text-gray-600 flex-shrink-0 tabular-nums">{row.spentPct}% · {row.physical}%</span>
                  </div>
                  <div className="space-y-1">
                    <div className="h-2 bg-gray-100 rounded-full overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.min(100, row.spentPct)}%`, backgroundColor: CHART_ORANGE }} /></div>
                    <div className="h-2 bg-gray-100 rounded-full overflow-hidden"><div className="h-full rounded-full" style={{ width: `${row.physical}%`, backgroundColor: CHART_BLUE }} /></div>
                  </div>
                  {row.spentPct - row.physical >= 15 && (
                    <p className="flex items-center gap-1 text-xs font-semibold text-red-700 mt-1">
                      <AlertTriangle className="w-3.5 h-3.5" /> Gasto {row.spentPct - row.physical} puntos por encima del avance
                    </p>
                  )}
                </div>
              ))}
            </div>
            <p className="text-xs text-gray-500 mt-3">El avance físico es el que se registra a mano en cada actividad.</p>
          </div>
        )}

        {/* Per-stage breakdown */}
        {filteredStages.map((stage) => {
          const stageActivities = activities.filter((a) => a.stageId === stage.id);
          const stageSpent = spentByStage.get(stage.id) ?? 0;
          const stageAvgPhysical = stageActivities.length > 0
            ? Math.round(stageActivities.reduce((s, a) => s + a.progressPercent, 0) / stageActivities.length)
            : 0;

          return (
            <div key={stage.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="p-4 border-b border-gray-50">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-orange-500" />
                    <span className="font-bold text-gray-900">{stage.name}</span>
                  </div>
                  <StatusBadge status={stage.status} type="stage" />
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="text-gray-400 mb-1">Financiero</div>
                    <ProgressBar value={stageSpent} max={stage.estimatedBudget} />
                    <div className="flex flex-wrap justify-between gap-x-1 text-gray-500 mt-1">
                      <span>{formatCurrency(stageSpent)}</span>
                      <span>de {formatCurrency(stage.estimatedBudget)}</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-gray-400 mb-1">Físico promedio: {stageAvgPhysical}%</div>
                    <ProgressBar value={stageAvgPhysical} max={100} color="bg-blue-500" />
                  </div>
                </div>
              </div>

              {stageActivities.map((activity) => {
                const spent = spentByActivity.get(activity.id) ?? 0;
                return (
                  <div key={activity.id} className="px-4 py-2.5 border-b border-gray-50 last:border-0">
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-1.5">
                        <HardHat className="w-3 h-3 text-gray-400" />
                        <span className="text-sm text-gray-700">{activity.name}</span>
                      </div>
                      <StatusBadge status={activity.status} type="activity" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <ProgressBar value={spent} max={activity.estimatedBudget} />
                        <div className="flex justify-between text-xs text-gray-400 mt-0.5">
                          <span>{formatCurrency(spent)}</span>
                          <span>{formatCurrency(activity.estimatedBudget)}</span>
                        </div>
                      </div>
                      <div>
                        <ProgressBar value={activity.progressPercent} max={100} color="bg-blue-400" />
                        <div className="text-xs text-gray-400 mt-0.5 text-right">{activity.progressPercent}% físico</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    );
  };

  // ── main render ───────────────────────────────────────────────────────────

  const { hidden: headerHidden, spacerHeight, headerRef } = useScrollAwareHeader();

  return (
    <div className="min-h-screen bg-gray-50 pb-24 font-sans">

      {/* Header */}
      <header
        ref={headerRef}
        className={cn(
          "fixed top-0 left-0 right-0 z-30 bg-white/90 backdrop-blur-md border-b border-gray-100 px-4 lg:px-8 py-3 shadow-sm",
          "transition-transform duration-300 ease-in-out",
          headerHidden ? '-translate-y-full' : 'translate-y-0',
        )}
      >
        <div className="flex items-center justify-between max-w-7xl mx-auto">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-orange-500 rounded-xl flex items-center justify-center">
              <Building2 className="w-4 h-4 text-white" />
            </div>
            <h1 className="text-lg font-bold text-gray-900">Obra</h1>
          </div>
        </div>
      </header>
      <div style={{ height: spacerHeight }} />

      <div className="px-4 lg:px-8 pt-4 max-w-7xl mx-auto space-y-4">

        {/* Tabs */}
        <div className="flex bg-gray-100 rounded-2xl p-1">
          <button
            onClick={() => setActiveTab('gestion')}
            className={cn(
              'flex-1 min-h-11 flex items-center justify-center gap-1.5 py-2 text-sm font-semibold rounded-xl transition-all',
              activeTab === 'gestion' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700',
            )}
          >
            <LayoutList className="w-4 h-4" />
            Gestión
          </button>
          <button
            onClick={() => setActiveTab('progreso')}
            className={cn(
              'flex-1 min-h-11 flex items-center justify-center gap-1.5 py-2 text-sm font-semibold rounded-xl transition-all',
              activeTab === 'progreso' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700',
            )}
          >
            <TrendingUp className="w-4 h-4" />
            Progreso
          </button>
          <button
            onClick={() => setActiveTab('cronograma')}
            className={cn(
              'flex-1 min-h-11 flex items-center justify-center gap-1.5 py-2 text-sm font-semibold rounded-xl transition-all',
              activeTab === 'cronograma' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700',
            )}
          >
            <CalendarDays className="w-4 h-4" />
            Fechas
          </button>
        </div>

        {/* Herramientas de la obra */}
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => navigate('/obra/trabajadores')} className="col-span-2 min-h-11 flex items-center justify-center gap-2 bg-orange-50 border border-orange-200 rounded-xl text-sm font-bold text-orange-700 active:bg-orange-100">
            <Users className="w-4 h-4" /> Trabajadores
          </button>
          <button onClick={() => navigate('/obra/estimador')} className="min-h-11 flex items-center justify-center gap-2 bg-white border border-gray-200 rounded-xl text-sm font-semibold text-gray-700 active:bg-gray-50">
            <Calculator className="w-4 h-4" /> Estimador
          </button>
          <button onClick={() => navigate('/obra/bitacora')} className="min-h-11 flex items-center justify-center gap-2 bg-white border border-gray-200 rounded-xl text-sm font-semibold text-gray-700 active:bg-gray-50">
            <BookOpen className="w-4 h-4" /> Bitácora
          </button>
        </div>

        {/* Project filter */}
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
          <button
            onClick={() => setSelectedProjectId('')}
            className={cn(
              'flex-shrink-0 min-h-11 px-3.5 rounded-xl text-sm font-semibold transition-colors',
              !selectedProjectId ? 'bg-orange-500 text-white' : 'bg-white text-gray-500 border border-gray-200 hover:border-orange-300',
            )}
          >
            Todos
          </button>
          {projects.map((p) => (
            <button
              key={p.id}
              onClick={() => setSelectedProjectId(p.id)}
              className={cn(
                'flex-shrink-0 min-h-11 px-3.5 rounded-xl text-sm font-semibold transition-colors',
                selectedProjectId === p.id ? 'bg-orange-500 text-white' : 'bg-white text-gray-500 border border-gray-200 hover:border-orange-300',
              )}
            >
              {p.name}
            </button>
          ))}
        </div>

        {/* Content */}
        {loading || dataLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-8 h-8 animate-spin text-orange-500" />
          </div>
        ) : activeTab === 'cronograma' ? (
          <ScheduleView activities={activities.filter((a) => filteredStages.some((s) => s.id === a.stageId))} />
        ) : activeTab === 'gestion' ? (
          <div className="space-y-3">
            {filteredStages.length === 0 ? (
              <div className="text-center py-16 space-y-3">
                <div className="w-16 h-16 bg-orange-100 rounded-full flex items-center justify-center mx-auto">
                  <Building2 className="w-8 h-8 text-orange-400" />
                </div>
                <p className="text-gray-500 font-medium">No hay etapas</p>
                {canEdit && (
                  <>
                    <p className="text-sm text-gray-400">Crea la primera etapa de tu obra.</p>
                    <button onClick={openNewStage} className="inline-flex min-h-11 items-center gap-2 bg-orange-500 text-white px-4 py-2 rounded-xl font-semibold text-sm">
                      <Plus className="w-4 h-4" /> Nueva Etapa
                    </button>
                  </>
                )}
              </div>
            ) : (
              filteredStages.map(renderStageCard)
            )}
          </div>
        ) : (
          renderProgressTab()
        )}
      </div>

      {activeTab === 'gestion' && canEdit && (
        <button
          onClick={openNewStage}
          aria-label="Nueva etapa"
          className="fixed bottom-[calc(5rem_+_env(safe-area-inset-bottom))] right-6 bg-orange-500 hover:bg-orange-600 text-white rounded-full p-4 shadow-xl active:scale-95 transition-transform z-40"
        >
          <Plus className="w-6 h-6" />
        </button>
      )}

      <ActionSheet
        open={menuStage !== null}
        title={menuStage?.name ?? ''}
        onClose={() => setMenuStage(null)}
        actions={menuStage ? [
          { label: 'Nueva actividad', icon: Plus, onClick: () => { setExpandedStageIds((prev) => new Set(prev).add(menuStage.id)); openNewActivity(menuStage.id); } },
          { label: 'Editar etapa', icon: Edit2, onClick: () => openEditStage(menuStage) },
          { label: 'Eliminar etapa', icon: Trash2, danger: true, onClick: () => { setDeletingStageId(menuStage.id); setDeleteError(''); } },
        ] : []}
      />
      <ActionSheet
        open={menuActivity !== null}
        title={menuActivity?.name ?? ''}
        onClose={() => setMenuActivity(null)}
        actions={menuActivity ? [
          { label: 'Actualizar avance', icon: Gauge, onClick: () => openProgress(menuActivity) },
          { label: 'Editar actividad', icon: Edit2, onClick: () => openEditActivity(menuActivity) },
          { label: 'Eliminar actividad', icon: Trash2, danger: true, onClick: () => { setDeletingActivityId(menuActivity.id); setDeleteError(''); } },
        ] : []}
      />

      {/* ── Avance físico ── */}
      {progressActivity && (
        <div role="dialog" aria-modal="true" aria-label="Actualizar avance" className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => setProgressActivity(null)} />
          <div className="relative bg-white w-full max-w-sm rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 pb-[calc(1.25rem_+_env(safe-area-inset-bottom))] animate-in slide-in-from-bottom-10 duration-200">
            <p className="text-sm font-bold text-gray-500 truncate">{progressActivity.name}</p>
            <p className="text-4xl font-bold text-gray-900 my-2 tabular-nums">{progressValue}%</p>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={progressValue}
              onChange={(e) => setProgressValue(Number(e.target.value))}
              aria-label="Avance físico"
              className="w-full h-11 accent-orange-500"
            />
            <div className="grid grid-cols-5 gap-1.5 mb-4">
              {[0, 25, 50, 75, 100].map((value) => (
                <button key={value} onClick={() => setProgressValue(value)} className={cn('min-h-11 rounded-lg text-sm font-semibold', progressValue === value ? 'bg-orange-500 text-white' : 'bg-gray-100 text-gray-700')}>
                  {value}
                </button>
              ))}
            </div>
            <button onClick={handleSaveProgress} disabled={progressSaving} className="w-full min-h-[52px] bg-orange-500 text-white rounded-xl font-bold disabled:opacity-50">
              {progressSaving ? 'Guardando…' : 'Guardar avance'}
            </button>
          </div>
        </div>
      )}

      {/* ── Stage Modal ── */}
      {showStageModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowStageModal(false)} />
          <div className="relative bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[calc(100dvh-5rem)] sm:max-h-[90dvh] overflow-y-auto animate-in slide-in-from-bottom-10 sm:zoom-in-95 duration-300">
            <div className="w-12 h-1.5 bg-gray-200 rounded-full mx-auto mt-3 mb-1 sm:hidden" />
            <div className="sticky top-0 bg-white px-6 py-4 border-b border-gray-100 flex items-center justify-between rounded-t-3xl">
              <h2 className="text-lg font-bold text-gray-900">{editingStage ? 'Editar Etapa' : 'Nueva Etapa'}</h2>
              <button onClick={() => setShowStageModal(false)} aria-label="Cerrar" className="p-2.5 bg-gray-100 hover:bg-gray-200 rounded-full">
                <X className="w-4 h-4 text-gray-600" />
              </button>
            </div>
            <form onSubmit={handleSaveStage} className="p-6 space-y-4">
              {stageError && (
                <div className="bg-red-50 text-red-600 text-sm p-3 rounded-xl flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                  {stageError}
                </div>
              )}
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5 ml-1">Nombre de la Etapa</label>
                <input
                  type="text"
                  value={stageForm.name}
                  onChange={(e) => setStageForm({ ...stageForm, name: e.target.value })}
                  placeholder="Ej: Plancha segundo nivel"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-orange-400 outline-none font-medium"
                  autoFocus
                  required
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5 ml-1">Proyecto</label>
                <select
                  value={stageForm.projectId}
                  onChange={(e) => setStageForm({ ...stageForm, projectId: e.target.value })}
                  className="w-full appearance-none bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-orange-400 outline-none font-medium"
                  required
                >
                  <option value="">Seleccionar proyecto...</option>
                  {activeProjects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5 ml-1">Presupuesto Estimado</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-medium">$</span>
                  <AmountInput
                    value={stageForm.estimatedBudget}
                    onChange={(v) => setStageForm({ ...stageForm, estimatedBudget: v })}
                    placeholder="0"
                    aria-label="Presupuesto estimado de la etapa"
                    className="w-full pl-8 pr-4 bg-gray-50 border border-gray-200 rounded-xl py-3 text-sm focus:ring-2 focus:ring-orange-400 outline-none font-medium"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5 ml-1">Estado</label>
                <select
                  value={stageForm.status}
                  onChange={(e) => setStageForm({ ...stageForm, status: e.target.value as StageStatus })}
                  className="w-full appearance-none bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-orange-400 outline-none font-medium"
                >
                  <option value="pending">Pendiente</option>
                  <option value="in_progress">En progreso</option>
                  <option value="paused">Pausada</option>
                  <option value="completed">Completada</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={stageSaving}
                className="w-full py-3 bg-orange-500 hover:bg-orange-600 text-white rounded-xl font-bold shadow-sm active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {stageSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Building2 className="w-4 h-4" />}
                {editingStage ? 'Guardar Cambios' : 'Crear Etapa'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ── Activity Modal ── */}
      {showActivityModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowActivityModal(false)} />
          <div className="relative bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[calc(100dvh-5rem)] sm:max-h-[90dvh] overflow-y-auto animate-in slide-in-from-bottom-10 sm:zoom-in-95 duration-300">
            <div className="w-12 h-1.5 bg-gray-200 rounded-full mx-auto mt-3 mb-1 sm:hidden" />
            <div className="sticky top-0 bg-white px-6 py-4 border-b border-gray-100 flex items-center justify-between rounded-t-3xl">
              <h2 className="text-lg font-bold text-gray-900">{editingActivity ? 'Editar Actividad' : 'Nueva Actividad'}</h2>
              <button onClick={() => setShowActivityModal(false)} aria-label="Cerrar" className="p-2.5 bg-gray-100 hover:bg-gray-200 rounded-full">
                <X className="w-4 h-4 text-gray-600" />
              </button>
            </div>
            <form onSubmit={handleSaveActivity} className="p-6 space-y-4">
              {activityError && (
                <div className="bg-red-50 text-red-600 text-sm p-3 rounded-xl flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                  {activityError}
                </div>
              )}
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5 ml-1">Nombre de la Actividad</label>
                <input
                  type="text"
                  value={activityForm.name}
                  onChange={(e) => setActivityForm({ ...activityForm, name: e.target.value })}
                  placeholder="Ej: Columnas, Encofrado, Fundir..."
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-orange-400 outline-none font-medium"
                  autoFocus
                  required
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5 ml-1">Presupuesto Estimado</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-medium">$</span>
                  <AmountInput
                    value={activityForm.estimatedBudget}
                    onChange={(v) => setActivityForm({ ...activityForm, estimatedBudget: v })}
                    placeholder="0"
                    aria-label="Presupuesto estimado de la actividad"
                    className="w-full pl-8 pr-4 bg-gray-50 border border-gray-200 rounded-xl py-3 text-sm focus:ring-2 focus:ring-orange-400 outline-none font-medium"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="activity-start" className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5 ml-1">Inicio planeado</label>
                  <input
                    id="activity-start"
                    type="date"
                    value={activityForm.plannedStart}
                    onChange={(e) => setActivityForm({ ...activityForm, plannedStart: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-3 text-sm focus:ring-2 focus:ring-orange-400 outline-none font-medium"
                  />
                </div>
                <div>
                  <label htmlFor="activity-end" className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5 ml-1">Fin planeado</label>
                  <input
                    id="activity-end"
                    type="date"
                    value={activityForm.plannedEnd}
                    onChange={(e) => setActivityForm({ ...activityForm, plannedEnd: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-3 text-sm focus:ring-2 focus:ring-orange-400 outline-none font-medium"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5 ml-1">
                  Avance Físico: {activityForm.progressPercent}%
                </label>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={activityForm.progressPercent}
                  onChange={(e) => setActivityForm({ ...activityForm, progressPercent: e.target.value })}
                  aria-label="Avance físico"
                  aria-valuetext={`${activityForm.progressPercent}%`}
                  className="w-full accent-orange-500"
                />
                <div className="flex justify-between text-xs text-gray-400 mt-1">
                  <span>0%</span><span>50%</span><span>100%</span>
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5 ml-1">Estado</label>
                <select
                  value={activityForm.status}
                  onChange={(e) => setActivityForm({ ...activityForm, status: e.target.value as ActivityStatus })}
                  className="w-full appearance-none bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-orange-400 outline-none font-medium"
                >
                  <option value="pending">Pendiente</option>
                  <option value="in_progress">En progreso</option>
                  <option value="completed">Completada</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={activitySaving}
                className="w-full py-3 bg-orange-500 hover:bg-orange-600 text-white rounded-xl font-bold shadow-sm active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {activitySaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <HardHat className="w-4 h-4" />}
                {editingActivity ? 'Guardar Cambios' : 'Crear Actividad'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ── Delete Stage Confirm ── */}
      {deletingStageId && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setDeletingStageId(null)} />
          <div className="relative bg-white rounded-3xl p-6 max-w-xs w-full text-center space-y-4 shadow-2xl animate-in zoom-in-95">
            <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center mx-auto">
              <Trash2 className="w-7 h-7 text-red-600" />
            </div>
            <h3 className="text-lg font-bold text-gray-900">¿Eliminar etapa?</h3>
            {(() => {
              const count = activities.filter(a => a.stageId === deletingStageId).length;
              return count > 0 ? (
                <p className="text-sm text-amber-700 bg-amber-50 rounded-xl p-2">
                  Esta etapa tiene {count} actividad{count !== 1 ? 'es' : ''}. Elimínalas primero para poder borrarla.
                </p>
              ) : (
                <p className="text-sm text-gray-500">Esta acción no se puede deshacer.</p>
              );
            })()}
            {deleteError && <p className="text-xs text-red-600 bg-red-50 p-2 rounded-xl">{deleteError}</p>}
            <div className="flex gap-3">
              <button onClick={() => setDeletingStageId(null)} className="flex-1 py-2.5 bg-gray-100 text-gray-700 font-bold rounded-xl text-sm">Cancelar</button>
              <button
                onClick={() => handleDeleteStage(deletingStageId)}
                disabled={deleteLoading}
                className="flex-1 py-2.5 bg-red-600 text-white font-bold rounded-xl text-sm disabled:opacity-50 flex items-center justify-center gap-1"
              >
                {deleteLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delete Activity Confirm ── */}
      {deletingActivityId && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setDeletingActivityId(null)} />
          <div className="relative bg-white rounded-3xl p-6 max-w-xs w-full text-center space-y-4 shadow-2xl animate-in zoom-in-95">
            <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center mx-auto">
              <Trash2 className="w-7 h-7 text-red-600" />
            </div>
            <h3 className="text-lg font-bold text-gray-900">¿Eliminar actividad?</h3>
            <p className="text-sm text-gray-500">No podrá eliminarse si tiene gastos asociados.</p>
            {deleteError && <p className="text-xs text-red-600 bg-red-50 p-2 rounded-xl">{deleteError}</p>}
            <div className="flex gap-3">
              <button onClick={() => setDeletingActivityId(null)} className="flex-1 py-2.5 bg-gray-100 text-gray-700 font-bold rounded-xl text-sm">Cancelar</button>
              <button
                onClick={() => handleDeleteActivity(deletingActivityId)}
                disabled={deleteLoading}
                className="flex-1 py-2.5 bg-red-600 text-white font-bold rounded-xl text-sm disabled:opacity-50 flex items-center justify-center gap-1"
              >
                {deleteLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
