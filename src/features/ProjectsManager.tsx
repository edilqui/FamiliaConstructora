import { useState, useEffect, FormEvent, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDashboardData } from '../hooks/useDashboardData';
import { useAuthStore } from '../store/useAuthStore';
import {
  FolderKanban,
  Plus,
  Edit2,
  Trash2,
  ArrowLeft,
  X,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Search,
  Banknote,
  TrendingUp,
  Receipt,
  PlayCircle,
  PauseCircle,
  StopCircle,
  Users,
  Check
} from 'lucide-react';
import { cn, formatCurrency } from '../lib/utils';
import { useScrollAwareHeader } from '../hooks/useScrollAwareHeader';
import {
  createProject,
  updateProject,
  deleteProject,
  getAllProjectsStats
} from '../services/projectService';
import type { Project } from '../types';
import ConfirmDialog from '../components/ConfirmDialog';
import { useSmartBack } from '../hooks/useSmartBack';
import { useModalHistory } from '../hooks/useModalHistory';
import ActionSheet, { MoreButton } from '../components/ActionSheet';
import { isMemberUser, projectParticipants } from '../lib/projectQuota';

interface ProjectFormData {
  id?: string;
  name: string;
  budget: number;
  status: 'active' | 'paused' | 'completed';
  hasQuota: boolean;
  memberIds: string[] | null; // null = todos los miembros
}

const EMPTY_FORM: ProjectFormData = { name: '', budget: 0, status: 'active', hasQuota: true, memberIds: null };

interface ProjectStats {
  totalSpent: number;
  transactionCount: number;
  contributionCount: number;
  expenseCount: number;
}

export default function ProjectsManager() {
  const navigate = useNavigate();
  const goBack = useSmartBack('/settings');
  const { projects, users } = useDashboardData();
  const user = useAuthStore((state) => state.user);
  const members = useMemo(() => users.filter(isMemberUser), [users]);

  // Estados
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState<ProjectFormData>(EMPTY_FORM);
  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Feedback
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState<'success' | 'error' | ''>('');

  // Stats
  const [projectsStats, setProjectsStats] = useState<Map<string, ProjectStats>>(new Map());
  const [loadingStats, setLoadingStats] = useState(true);

  // Cargar estadísticas
  useEffect(() => {
    const loadProjectsStats = async () => {
      setLoadingStats(true);
      try {
        const stats = await getAllProjectsStats(projects);
        setProjectsStats(stats);
      } catch (error) {
        console.error('Error stats:', error);
      } finally {
        setLoadingStats(false);
      }
    };
    if (projects.length > 0) loadProjectsStats();
    else setLoadingStats(false);
  }, [projects]);

  // Filtrar Proyectos
  const filteredProjects = useMemo(() => {
    return projects.filter(p => 
      p.name.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [projects, searchTerm]);

  // --- HANDLERS ---
  const showFeedback = (msg: string, type: 'success' | 'error') => {
    setMessage(msg);
    setMessageType(type);
    setTimeout(() => setMessage(''), 3000);
  };

  const handleOpenCreateForm = () => {
    setFormData(EMPTY_FORM);
    setIsEditing(false);
    setShowForm(true);
  };

  const handleOpenEditForm = (project: Project) => {
    setFormData({ ...project, hasQuota: !!project.hasQuota, memberIds: project.memberIds?.length ? project.memberIds : null });
    setIsEditing(true);
    setShowForm(true);
  };

  const handleCloseForm = () => {
    setShowForm(false);
    setFormData(EMPTY_FORM);
  };

  const isChosen = (userId: string) => !formData.memberIds || formData.memberIds.includes(userId);
  const toggleMember = (userId: string) => {
    const current = formData.memberIds ?? members.map((m) => m.id);
    const next = current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId];
    // Todos marcados se guarda como null: así un miembro nuevo entra solo
    const all = members.every((m) => next.includes(m.id));
    setFormData({ ...formData, memberIds: all ? null : next });
  };

  // El atrás del sistema cierra el formulario en lugar de salir de la pantalla
  useModalHistory(showForm, handleCloseForm);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading || !user) return;
    if (!formData.name.trim()) return showFeedback('Nombre requerido', 'error');
    if (formData.hasQuota && formData.memberIds?.length === 0) return showFeedback('Elige al menos un integrante', 'error');

    setLoading(true);
    try {
      if (isEditing && formData.id) {
        const { id, name, budget, status, hasQuota, memberIds } = formData;
        const before = projects.find((p) => p.id === id);
        if (!before) throw new Error('El proyecto ya no existe');
        await updateProject(before, { name, budget, status, hasQuota, memberIds }, users, user);
        showFeedback('Proyecto actualizado', 'success');
      } else {
        const { name, budget, status, hasQuota, memberIds } = formData;
        await createProject({ name, budget, status, hasQuota, memberIds }, user);
        showFeedback('Proyecto creado', 'success');
      }
      setTimeout(handleCloseForm, 500);
    } catch (error) {
      showFeedback('Error al guardar', 'error');
    } finally {
      setLoading(false);
    }
  };

  // Confirmación con modal propio (antes usaba window.confirm nativo)
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);

  const [menuProject, setMenuProject] = useState<{ project: Project; canDelete: boolean } | null>(null);
  const handleDelete = (project: Project) => setProjectToDelete(project);

  const confirmDelete = async () => {
    if (!projectToDelete || loading || !user) return;
    setLoading(true);
    try {
      const result = await deleteProject(projectToDelete, user);
      if (result.success) showFeedback(result.message, 'success');
      else showFeedback(result.message, 'error');
    } catch (error) {
      showFeedback('Error al eliminar', 'error');
    } finally {
      setLoading(false);
      setProjectToDelete(null);
    }
  };

  // Helper para estilos de estado
  const getStatusStyles = (status: string) => {
    switch (status) {
      case 'active': return { bg: 'bg-green-100', text: 'text-green-700', icon: PlayCircle, label: 'Activo' };
      case 'paused': return { bg: 'bg-yellow-100', text: 'text-yellow-700', icon: PauseCircle, label: 'Pausado' };
      case 'completed': return { bg: 'bg-blue-100', text: 'text-blue-700', icon: StopCircle, label: 'Terminado' };
      default: return { bg: 'bg-gray-100', text: 'text-gray-700', icon: FolderKanban, label: status };
    }
  };

  const { hidden: headerHidden, spacerHeight, headerRef } = useScrollAwareHeader();

  return (
    <div className="min-h-screen bg-gray-50 pb-24 font-sans">
      <ActionSheet
        open={menuProject !== null}
        title={menuProject?.project.name ?? ''}
        onClose={() => setMenuProject(null)}
        actions={menuProject ? [
          { label: 'Editar proyecto', icon: Edit2, onClick: () => handleOpenEditForm(menuProject.project) },
          ...(menuProject.canDelete ? [{ label: 'Eliminar proyecto', icon: Trash2, danger: true, onClick: () => handleDelete(menuProject.project) }] : []),
        ] : []}
      />

      {/* --- HEADER STICKY --- */}
      <header
        ref={headerRef}
        className={cn(
          "fixed top-0 left-0 right-0 z-30 bg-white/90 backdrop-blur-md border-b border-gray-100 px-4 lg:px-8 py-3 lg:py-4 shadow-sm",
          "transition-transform duration-300 ease-in-out",
          headerHidden ? '-translate-y-full' : 'translate-y-0',
        )}
      >
        <div className="flex items-center gap-3 mb-3">
          <button
            onClick={goBack}
            aria-label="Volver a Configuración"
            className="p-2.5 -ml-1 hover:bg-gray-100 rounded-full transition-colors text-gray-600"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-lg lg:text-2xl font-bold text-gray-900">Proyectos</h1>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            placeholder="Buscar proyecto..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-gray-100 text-sm py-2.5 pl-9 pr-4 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all placeholder:text-gray-400"
          />
        </div>
      </header>
      <div style={{ height: spacerHeight }} />

      {/* Confirmación de borrado unificada */}
      <ConfirmDialog
        open={projectToDelete !== null}
        title={`¿Eliminar "${projectToDelete?.name ?? ''}"?`}
        message="Si tiene movimientos asociados no podrá eliminarse."
        loading={loading}
        onConfirm={confirmDelete}
        onCancel={() => setProjectToDelete(null)}
      />

      {/* --- TOAST --- */}
      {message && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 animate-in fade-in slide-in-from-top-4 w-[90%] max-w-sm">
          <div className={cn(
            "flex items-center gap-3 p-3 rounded-xl shadow-lg border text-sm font-medium",
            messageType === 'success' ? "bg-white border-green-200 text-green-700" : "bg-white border-red-200 text-red-700"
          )}>
            {messageType === 'success' ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
            {message}
          </div>
        </div>
      )}

      {/* --- LISTA DE PROYECTOS --- */}
      <div className="px-4 lg:px-8 pt-4 lg:pt-6 max-w-7xl mx-auto space-y-4">
        {filteredProjects.length === 0 ? (
          <div className="text-center py-12 opacity-60">
            <FolderKanban className="w-12 h-12 mx-auto mb-2 text-gray-300" />
            <p className="text-sm text-gray-500">
              {searchTerm ? 'No se encontraron resultados' : 'Crea tu primer proyecto'}
            </p>
          </div>
        ) : (
          filteredProjects.map((project) => {
            const stats = projectsStats.get(project.id);
            const statusStyle = getStatusStyles(project.status);
            const StatusIcon = statusStyle.icon;
            
            // Cálculos
            const totalSpent = stats?.totalSpent || 0;
            const budget = project.budget;
            const hasBudget = budget > 0;
            const percentSpent = hasBudget ? (totalSpent / budget) * 100 : 0;
            const isOverBudget = hasBudget && totalSpent > budget;
            const canDelete = (stats?.transactionCount || 0) === 0;

            return (
              <div 
                key={project.id} 
                className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 transition-all hover:shadow-md"
              >
                {/* Cabecera Tarjeta */}
                <div className="flex justify-between items-start mb-3">
                  <div className="flex gap-3">
                    <div className="p-2.5 bg-orange-50 rounded-xl h-fit">
                      <FolderKanban className="w-5 h-5 text-orange-600" />
                    </div>
                    <div>
                      <h3 className="font-bold text-gray-900 leading-tight">{project.name}</h3>
                      <div className={cn(
                        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide mt-1",
                        statusStyle.bg, statusStyle.text
                      )}>
                        <StatusIcon className="w-3 h-3" />
                        {statusStyle.label}
                      </div>
                      {project.hasQuota && (
                        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide mt-1 ml-1 bg-emerald-50 text-emerald-700">
                          <Users className="w-3 h-3" />
                          Cuota · {projectParticipants(project, users).length}
                        </div>
                      )}
                    </div>
                  </div>

                  <MoreButton label={`Opciones de ${project.name}`} onClick={() => setMenuProject({ project, canDelete: canDelete && !loadingStats })} />
                </div>

                {/* Métricas Financieras */}
                <div className="bg-gray-50 rounded-xl p-3 mb-3">
                  <div className="flex justify-between items-end mb-1">
                    <span className="text-xs text-gray-500 font-medium">Ejecutado</span>
                    <span className={cn(
                      "text-lg font-bold",
                      isOverBudget ? "text-red-600" : "text-gray-900"
                    )}>
                      {formatCurrency(totalSpent)}
                    </span>
                  </div>

                  {/* Barra de Progreso */}
                  {hasBudget ? (
                    <div className="space-y-1.5">
                      <div className="w-full bg-gray-200 rounded-full h-1.5 overflow-hidden">
                        <div 
                          className={cn(
                            "h-full rounded-full transition-all duration-500",
                            percentSpent > 100 ? "bg-red-500" : percentSpent > 80 ? "bg-amber-500" : "bg-blue-500"
                          )}
                          style={{ width: `${Math.min(percentSpent, 100)}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-xs text-gray-400 font-medium uppercase">
                        <span>{percentSpent.toFixed(0)}% Gastado</span>
                        <span>Presupuesto: {formatCurrency(budget)}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 text-xs text-gray-400 uppercase font-bold tracking-wider">
                      <TrendingUp className="w-3 h-3" /> Sin límite de presupuesto
                    </div>
                  )}
                </div>

                {/* Footer Stats */}
                <div className="flex gap-4 text-xs text-gray-500 px-1">
                  <div className="flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5" />
                    <span>{stats?.expenseCount || 0} gastos</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Banknote className="w-3.5 h-3.5" />
                    <span>{stats?.contributionCount || 0} aportes</span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* --- FAB --- */}
      <button
        onClick={handleOpenCreateForm}
        className="fixed bottom-[calc(5rem_+_env(safe-area-inset-bottom))] right-6 bg-orange-600 hover:bg-orange-700 text-white rounded-full p-4 shadow-xl active:scale-95 transition-all z-40 flex items-center gap-2"
      >
        <Plus className="w-6 h-6" />
        <span className="font-medium text-sm pr-1">Nuevo</span>
      </button>

      {/* --- MODAL --- */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-[90dvh] overflow-y-auto animate-in zoom-in-95 duration-200">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
              <h2 className="font-bold text-gray-800">
                {isEditing ? 'Editar Proyecto' : 'Nuevo Proyecto'}
              </h2>
              <button onClick={handleCloseForm} className="p-1 rounded-full hover:bg-gray-200 text-gray-500">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 ml-1">Nombre</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Ej: Remodelación Baño"
                  className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:bg-white focus:outline-none transition-all"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 ml-1">Presupuesto</label>
                <div className="relative">
                  <Banknote className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formData.budget}
                    onChange={(e) => setFormData({ ...formData, budget: parseFloat(e.target.value) || 0 })}
                    className="w-full pl-10 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:bg-white focus:outline-none transition-all font-mono"
                  />
                </div>
                <p className="text-xs text-gray-400 mt-1 ml-1">Pon 0 para presupuesto ilimitado</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-1.5 ml-1">Estado</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { val: 'active', label: 'Activo', icon: PlayCircle },
                    { val: 'paused', label: 'Pausa', icon: PauseCircle },
                    { val: 'completed', label: 'Fin', icon: CheckCircle2 }
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => setFormData({...formData, status: opt.val as any})}
                      className={cn(
                        "flex flex-col items-center gap-1 p-2 rounded-xl border transition-all",
                        formData.status === opt.val 
                          ? "bg-blue-50 border-blue-500 text-blue-700 shadow-sm" 
                          : "bg-white border-gray-200 text-gray-500 hover:bg-gray-50"
                      )}
                    >
                      <opt.icon className="w-5 h-5" />
                      <span className="text-xs font-bold uppercase">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* CUOTA POR INTEGRANTE */}
              <div className="rounded-xl border border-gray-200 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, hasQuota: !formData.hasQuota })}
                  aria-pressed={formData.hasQuota}
                  className="w-full flex items-center justify-between gap-3 p-3 text-left"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-gray-800">Lleva cuota por integrante</span>
                    <span className="block text-xs text-gray-500">Reparte el presupuesto y muestra cuánto le falta a cada uno</span>
                  </span>
                  <span className={cn('w-11 h-6 rounded-full p-0.5 transition-colors flex-shrink-0', formData.hasQuota ? 'bg-emerald-500' : 'bg-gray-300')}>
                    <span className={cn('block w-5 h-5 bg-white rounded-full shadow transition-transform', formData.hasQuota && 'translate-x-5')} />
                  </span>
                </button>
                {formData.hasQuota && (
                  <div className="border-t border-gray-100 p-3 bg-gray-50/60">
                    <p className="text-xs font-bold text-gray-500 uppercase mb-2">Integrantes</p>
                    <div className="space-y-1">
                      {members.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => toggleMember(m.id)}
                          className="w-full min-h-11 flex items-center gap-3 px-2 rounded-lg hover:bg-white text-left"
                        >
                          <span className={cn('w-5 h-5 rounded-md border-2 flex items-center justify-center flex-shrink-0', isChosen(m.id) ? 'bg-emerald-500 border-emerald-500' : 'border-gray-300 bg-white')}>
                            {isChosen(m.id) && <Check className="w-3.5 h-3.5 text-white" />}
                          </span>
                          <span className="text-sm text-gray-800 truncate">{m.name}</span>
                        </button>
                      ))}
                    </div>
                    <p className="text-xs text-gray-400 mt-2">Los colaboradores no llevan cuota; lo que aportan ayuda a completar el proyecto principal.</p>
                  </div>
                )}
              </div>

              <div className="pt-2 flex gap-3">
                <button type="button" onClick={handleCloseForm} className="flex-1 py-3 text-sm font-semibold text-gray-600 hover:bg-gray-100 rounded-xl">
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 py-3 bg-blue-600 text-white rounded-xl text-sm font-semibold shadow-md active:scale-95 transition-all flex items-center justify-center gap-2"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  {isEditing ? 'Guardar' : 'Crear'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}