import { useState, useMemo, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDashboardData } from '../hooks/useDashboardData';
import { useConstructionData } from '../hooks/useConstructionData';
import { useAuthStore } from '../store/useAuthStore';
import {
  Search, Filter, Plus, Minus, ArrowUpCircle, ArrowDownCircle,
  Trash2, Wallet, ArrowLeft, MoreVertical, Check, Tag, HardHat, X,
  Download, Paperclip, Loader2, HandCoins, Undo2,
} from 'lucide-react';
import { buildTransactionsCsv, downloadCsv } from '../lib/exportCsv';
import { cn, formatCurrency } from '../lib/utils';
import { useScrollAwareHeader } from '../hooks/useScrollAwareHeader';
import { useModalHistory } from '../hooks/useModalHistory';
import { toast } from '../store/useToastStore';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import ContributionForm from './ContributionForm';
import TransactionForm from './TransactionForm';
import NotificationButton from '../components/NotificationButton';
import CategorySelector from '../components/CategorySelector';
import ActivitySelector from '../components/ActivitySelector';
import TransactionDetail from '../components/TransactionDetail';
import { runAfterModalClosed } from '../hooks/useModalHistory';
import type { Transaction } from '../types';
import { bulkUpdateTransactions, bulkClearActivityFromTransactions } from '../services/transactionService';
import { cashEffect, isLoanType } from '../lib/loans';
import LoanForm from '../components/LoanForm';

export default function Expenses() {
  const navigate = useNavigate();
  const { transactions, users, projects, categories, totalContributions, totalExpenses, totalInBox, loading } = useDashboardData();
  const { stages, activities } = useConstructionData();
  const user = useAuthStore((state) => state.user);

  // ── Formularios normales ────────────────────────────────────────────────────
  const [showContributionForm, setShowContributionForm] = useState(false);
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [transactionToEdit, setTransactionToEdit] = useState<typeof transactions[0] | undefined>(undefined);
  const [isFabOpen, setIsFabOpen] = useState(false);

  const collaborator = user?.role === 'collaborator';

  // Préstamos y devoluciones se editan en su propio formulario
  const [loanForm, setLoanForm] = useState<{ type: 'loan' | 'loan_repayment'; editing?: Transaction; duplicateFrom?: Transaction } | null>(null);

  const handleEditTransaction = (transaction: typeof transactions[0]) => {
    if (isLoanType(transaction.type)) {
      if (collaborator) { toast('Solo un miembro puede cambiar los préstamos', { type: 'info' }); return; }
      setLoanForm({ type: transaction.type as 'loan' | 'loan_repayment', editing: transaction });
      return;
    }
    if (collaborator && transaction.type === 'expense') {
      toast('Solo un miembro puede modificar los gastos', { type: 'info' });
      return;
    }
    setTransactionToEdit(transaction);
    if (transaction.type === 'expense') setShowExpenseForm(true);
    else setShowContributionForm(true);
  };
  const handleCloseExpenseForm = () => { setShowExpenseForm(false); setTransactionToEdit(undefined); setDuplicateSource(undefined); };
  const handleCloseContributionForm = () => { setShowContributionForm(false); setTransactionToEdit(undefined); setDuplicateSource(undefined); };

  // ── Detalle (resumen antes de editar) y duplicar ───────────────────────────
  const [detailId, setDetailId] = useState<string | null>(null);
  const [duplicateSource, setDuplicateSource] = useState<{ transaction: Transaction; paymentSource: string; lender?: string } | undefined>(undefined);
  // Se busca por id para reflejar ediciones y cerrarse si el movimiento se elimina
  const detailTransaction = transactions.find((t) => t.id === detailId);
  // Un aporte de bolsillo o el préstamo con que se pagó un gasto se gestionan desde el gasto;
  // el aporte de un préstamo perdonado, desde esa devolución
  const linkedExpenseOf = (t: Transaction) => {
    if (!t.linkedTransactionId || t.type === 'expense' || t.type === 'loan_repayment') return undefined;
    return transactions.find((x) => x.id === t.linkedTransactionId && (x.type === 'expense' || x.type === 'loan_repayment'));
  };

  const detailEditTarget = detailTransaction && (linkedExpenseOf(detailTransaction) ?? detailTransaction);
  const detailEditHint = !detailEditTarget ? undefined
    : collaborator ? (detailEditTarget.type === 'expense' ? 'Solo un miembro puede modificar los gastos'
      : isLoanType(detailEditTarget.type) ? 'Solo un miembro puede cambiar los préstamos'
      : 'Solo un miembro puede cambiar un aporte ya registrado')
    : undefined;
  const detailDuplicateHint = !detailEditTarget ? undefined
    : collaborator && detailEditTarget.type === 'expense' ? 'Solo un miembro puede registrar gastos'
    : collaborator && isLoanType(detailEditTarget.type) ? 'Solo un miembro puede registrar préstamos'
    : detailEditTarget.forgiven ? 'Un saldo perdonado no se duplica'
    : undefined;

  const handleDetailEdit = () => {
    if (detailEditTarget) handleEditTransaction(detailEditTarget);
  };

  const handleDetailDuplicate = () => {
    if (!detailTransaction || !detailEditTarget) return;
    const target = detailEditTarget;
    setDetailId(null);
    if (isLoanType(target.type)) {
      runAfterModalClosed(() => setLoanForm({ type: target.type as 'loan' | 'loan_repayment', duplicateFrom: target }));
      return;
    }
    // Pago directo o con préstamo: se duplica el gasto con la misma forma de pago
    const linked = target.linkedTransactionId ? transactions.find((x) => x.id === target.linkedTransactionId) : undefined;
    const copy = {
      transaction: target,
      paymentSource: linked?.type === 'loan' ? 'loan' : linked?.userId ?? 'caja',
      lender: linked?.type === 'loan' ? linked.lenderName : undefined,
    };
    runAfterModalClosed(() => {
      setTransactionToEdit(undefined);
      setDuplicateSource(copy);
      if (copy.transaction.type === 'expense') setShowExpenseForm(true);
      else setShowContributionForm(true);
    });
  };

  // ── Filtros ─────────────────────────────────────────────────────────────────
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'contribution' | 'expense' | 'loans'>('all');
  const [filterProject, setFilterProject] = useState('all');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  useModalHistory(showFilters, () => setShowFilters(false));

  // ── Selección múltiple ──────────────────────────────────────────────────────
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkAction, setBulkAction] = useState<'none' | 'menu' | 'category' | 'activity'>('none');
  const [bulkCategoryId, setBulkCategoryId] = useState('');
  const [bulkCategoryName, setBulkCategoryName] = useState('');
  const [bulkStageId, setBulkStageId] = useState('');
  const [bulkStageName, setBulkStageName] = useState('');
  const [bulkActivityId, setBulkActivityId] = useState('');
  const [bulkActivityName, setBulkActivityName] = useState('');
  const [isBulkSaving, setIsBulkSaving] = useState(false);
  const [bulkError, setBulkError] = useState('');

  // ── Long press refs ─────────────────────────────────────────────────────────
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressActivated = useRef(false);

  const startLongPress = useCallback((id: string) => {
    longPressActivated.current = false;
    if (collaborator) return;
    longPressTimer.current = setTimeout(() => {
      longPressActivated.current = true;
      if (navigator.vibrate) navigator.vibrate(50);
      setIsSelectionMode(true);
      setSelectedIds(new Set([id]));
    }, 500);
  }, [collaborator]);

  const cancelLongPress = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  }, []);

  const handleItemClick = (t: typeof transactions[0]) => {
    if (longPressActivated.current) {
      longPressActivated.current = false;
      return;
    }
    if (isSelectionMode) {
      toggleSelection(t.id);
      return;
    }
    setDetailId(t.id);
  };

  const toggleSelection = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(filteredTransactions.map(t => t.id)));

  const exitSelectionMode = () => {
    setIsSelectionMode(false);
    setSelectedIds(new Set());
    setBulkAction('none');
    setBulkError('');
  };

  // ── Bulk actions (solo aplican a gastos) ───────────────────────────────────
  const handleBulkCategory = async () => {
    if (!bulkCategoryId) { setBulkError('Selecciona una categoría'); return; }
    if (selectedExpenseIds.length === 0 || !user) { setBulkError('Ningún gasto seleccionado'); return; }
    setIsBulkSaving(true); setBulkError('');
    try {
      await bulkUpdateTransactions(selectedExpenses, { categoryId: bulkCategoryId, categoryName: bulkCategoryName }, user);
      toast(`Categoría aplicada a ${selectedExpenseIds.length} gasto${selectedExpenseIds.length !== 1 ? 's' : ''}`);
      exitSelectionMode();
    } catch { setBulkError('Error al guardar, intenta de nuevo'); }
    finally { setIsBulkSaving(false); }
  };

  const handleBulkActivity = async () => {
    if (!bulkActivityId) { setBulkError('Selecciona una actividad'); return; }
    if (selectedExpenseIds.length === 0 || !user) { setBulkError('Ningún gasto seleccionado'); return; }
    setIsBulkSaving(true); setBulkError('');
    try {
      await bulkUpdateTransactions(selectedExpenses, {
        stageId: bulkStageId, stageName: bulkStageName,
        activityId: bulkActivityId, activityName: bulkActivityName,
      }, user);
      toast(`Actividad aplicada a ${selectedExpenseIds.length} gasto${selectedExpenseIds.length !== 1 ? 's' : ''}`);
      exitSelectionMode();
    } catch { setBulkError('Error al guardar, intenta de nuevo'); }
    finally { setIsBulkSaving(false); }
  };

  const handleBulkClearActivity = async () => {
    if (selectedExpenseIds.length === 0 || !user) { setBulkError('Ningún gasto seleccionado'); return; }
    setIsBulkSaving(true); setBulkError('');
    try {
      await bulkClearActivityFromTransactions(selectedExpenses, user);
      toast('Asociación de obra eliminada');
      exitSelectionMode();
    } catch { setBulkError('Error al guardar, intenta de nuevo'); }
    finally { setIsBulkSaving(false); }
  };

  // ── Atrás del sistema: cierra búsqueda, selección, sheets y FAB ────────────
  useModalHistory(showSearch, () => { setShowSearch(false); setSearchTerm(''); setShowFilters(false); });
  useModalHistory(isSelectionMode, exitSelectionMode);
  useModalHistory(bulkAction !== 'none', () => setBulkAction('none'));

  // ── Saldo de caja después de cada movimiento ────────────────────────────────
  // Se calcula sobre TODAS las transacciones en orden cronológico (con fecha de
  // registro como desempate), independiente de los filtros activos, para que
  // cada fila muestre cuánto quedó realmente en caja tras ese movimiento.
  const runningBalanceById = useMemo(() => {
    const sorted = [...transactions].sort((a, b) =>
      a.date.getTime() - b.date.getTime() ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.id.localeCompare(b.id)
    );
    const map = new Map<string, number>();
    let balance = 0;
    for (const t of sorted) {
      balance += cashEffect(t);
      map.set(t.id, balance);
    }
    return map;
  }, [transactions]);

  // ── Computed ────────────────────────────────────────────────────────────────
  const filteredTransactions = useMemo(() => {
    let filtered = [...transactions];
    if (filterType === 'loans') filtered = filtered.filter(t => isLoanType(t.type));
    else if (filterType !== 'all') filtered = filtered.filter(t => t.type === filterType);
    if (filterProject !== 'all') filtered = filtered.filter(t => t.projectId === filterProject);
    if (filterCategory !== 'all') filtered = filtered.filter(t => t.categoryId === filterCategory);
    if (filterDateFrom) {
      const from = new Date(filterDateFrom + 'T00:00:00');
      filtered = filtered.filter(t => t.date >= from);
    }
    if (filterDateTo) {
      const to = new Date(filterDateTo + 'T23:59:59.999');
      filtered = filtered.filter(t => t.date <= to);
    }
    if (searchTerm) filtered = filtered.filter(t => t.description.toLowerCase().includes(searchTerm.toLowerCase()));
    filtered.sort((a, b) => b.date.getTime() - a.date.getTime());
    return filtered;
  }, [transactions, filterType, filterProject, filterCategory, filterDateFrom, filterDateTo, searchTerm]);

  const filteredStats = useMemo(() => ({
    contributions: filteredTransactions.filter(t => t.type === 'contribution').reduce((s, t) => s + t.amount, 0),
    expenses: filteredTransactions.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0),
  }), [filteredTransactions]);

  const selectedTotal = useMemo(
    () => filteredTransactions.filter(t => selectedIds.has(t.id)).reduce((s, t) => s + t.amount, 0),
    [filteredTransactions, selectedIds],
  );

  const hasActiveFilters = filterType !== 'all' || filterProject !== 'all' || filterCategory !== 'all' || searchTerm !== '' || filterDateFrom !== '' || filterDateTo !== '';

  const handleExportCsv = () => {
    if (filteredTransactions.length === 0) {
      toast('No hay movimientos para exportar', { type: 'info' });
      return;
    }
    const today = format(new Date(), 'yyyy-MM-dd');
    downloadCsv(buildTransactionsCsv(filteredTransactions), `movimientos-${today}.csv`);
    toast(`${filteredTransactions.length} movimientos exportados a CSV`);
  };
  const allVisibleSelected = filteredTransactions.length > 0 && filteredTransactions.every(t => selectedIds.has(t.id));

  // Solo los gastos dentro de la selección son elegibles para cambios de categoría/actividad
  const selectedExpenses = useMemo(
    () => filteredTransactions.filter(t => selectedIds.has(t.id) && t.type === 'expense'),
    [filteredTransactions, selectedIds],
  );
  const selectedExpenseIds = selectedExpenses.map(t => t.id);

  const groupedCategories = useMemo(() => {
    const groups = categories.filter(c => c.isGroup === true);
    const regular = categories.filter(c => !c.isGroup);
    const grouped: { group: { id: string; name: string } | null; items: typeof categories }[] = [];
    groups.forEach(g => {
      const items = regular.filter(c => c.parentId === g.id);
      if (items.length > 0) grouped.push({ group: { id: g.id, name: g.name }, items });
    });
    const orphans = regular.filter(c => !c.parentId);
    if (orphans.length > 0) grouped.push({ group: null, items: orphans });
    return grouped;
  }, [categories]);

  const groupedTransactions = useMemo(() => {
    const groups: { [key: string]: typeof filteredTransactions } = {};
    filteredTransactions.forEach(t => {
      const d = new Date(t.date);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push(t);
    });
    return groups;
  }, [filteredTransactions]);

  // ── Render ──────────────────────────────────────────────────────────────────
  const { hidden, spacerHeight, headerRef } = useScrollAwareHeader();
  const headerHidden = !isSelectionMode && hidden;

  return (
    <div className="min-h-screen bg-gray-50 pb-24 font-sans">

      {/* HEADER */}
      <header
        ref={headerRef}
        className={cn(
          "fixed top-0 left-0 right-0 z-30 bg-white/90 backdrop-blur-md border-b border-gray-100 px-4 lg:px-8 py-3 lg:py-4 shadow-sm",
          "transition-transform duration-300 ease-in-out",
          headerHidden ? '-translate-y-full' : 'translate-y-0',
        )}
      >

        {isSelectionMode ? (
          /* ── Barra de selección ── */
          <div className="flex items-center gap-3 min-h-[40px]">
            <button
              onClick={exitSelectionMode}
              aria-label="Salir del modo selección"
              className="p-2.5 -ml-1 rounded-full hover:bg-gray-100 transition-colors flex-shrink-0"
            >
              <ArrowLeft className="w-5 h-5 text-gray-700" />
            </button>
            <div className="flex-1 min-w-0">
              <p className="font-bold text-gray-900 text-sm leading-tight">
                {selectedIds.size} seleccionada{selectedIds.size !== 1 ? 's' : ''}
              </p>
              <p className="text-xs text-blue-600 font-semibold">{formatCurrency(selectedTotal)}</p>
            </div>
            <button
              onClick={allVisibleSelected ? () => setSelectedIds(new Set()) : selectAll}
              className="min-h-11 text-sm font-semibold text-blue-600 hover:text-blue-700 px-2 py-1 rounded-lg hover:bg-blue-50 transition-colors flex-shrink-0"
            >
              {allVisibleSelected ? 'Ninguno' : 'Todos'}
            </button>
            <button
              onClick={() => { setBulkAction('menu'); setBulkError(''); }}
              disabled={selectedIds.size === 0}
              aria-label="Acciones para lo seleccionado"
              className="p-2 rounded-full hover:bg-gray-100 transition-colors disabled:opacity-30 flex-shrink-0"
            >
              <MoreVertical className="w-5 h-5 text-gray-700" />
            </button>
          </div>
        ) : (
          /* ── Header normal ── */
          <>
            {showSearch ? (
              /* ── Modo búsqueda ── */
              <div className="flex items-center gap-2 min-h-[40px]">
                <button
                  onClick={() => { setShowSearch(false); setSearchTerm(''); setShowFilters(false); }}
                  aria-label="Cerrar búsqueda"
                  className="p-2.5 -ml-1 rounded-full hover:bg-gray-100 transition-colors flex-shrink-0"
                >
                  <ArrowLeft className="w-5 h-5 text-gray-700" />
                </button>
                <input
                  autoFocus
                  type="text"
                  placeholder="Buscar gasto o aporte..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  className="flex-1 bg-gray-100 text-sm py-2 px-3 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all placeholder:text-gray-400"
                />
                {searchTerm && (
                  <button
                    onClick={() => setSearchTerm('')}
                    aria-label="Borrar búsqueda"
                    className="p-1.5 rounded-full hover:bg-gray-100 transition-colors flex-shrink-0"
                  >
                    <X className="w-4 h-4 text-gray-500" />
                  </button>
                )}
              </div>
            ) : (
              /* ── Modo normal ── */
              <div className="flex items-center gap-1 min-h-[40px]">
                <div className="flex-1 min-w-0">
                  <h1 className="text-lg lg:text-2xl font-bold text-gray-900 leading-tight">Movimientos</h1>
                  <p className="text-xs text-gray-500 leading-tight">
                    En caja: <span className={cn('font-bold tabular-nums', totalInBox < 0 ? 'text-red-600' : 'text-emerald-700')}>{formatCurrency(totalInBox)}</span>
                  </p>
                </div>
                <button
                  onClick={() => setShowSearch(true)}
                  aria-label="Buscar movimientos"
                  className="p-2.5 rounded-full text-gray-500 hover:bg-gray-100 transition-colors"
                >
                  <Search className="w-5 h-5" />
                </button>
                <NotificationButton />
                <button
                  onClick={() => setShowFilters(!showFilters)}
                  aria-label="Filtrar movimientos"
                  className={cn('p-2.5 rounded-full transition-colors relative', hasActiveFilters ? 'bg-blue-50 text-blue-600' : 'text-gray-500 hover:bg-gray-100')}
                >
                  <Filter className="w-5 h-5" />
                  {hasActiveFilters && <span className="absolute top-1 right-1 w-2 h-2 bg-blue-600 rounded-full ring-2 ring-white" />}
                </button>
              </div>
            )}
          </>
        )}
      </header>
      <div style={{ height: spacerHeight }} />

      <div className="px-4 lg:px-8 pt-4 lg:pt-6 max-w-7xl mx-auto">

        {/* RESUMEN */}
        {!isSelectionMode && (
          <div className="grid grid-cols-2 gap-3 mb-6">
            <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-4 flex flex-col justify-between relative overflow-hidden">
              <div className="absolute top-0 right-0 p-3 opacity-10"><ArrowUpCircle className="w-12 h-12 text-emerald-600" /></div>
              <p className="text-xs font-semibold text-emerald-700 uppercase tracking-wide mb-1">Total Aportes</p>
              <p className="text-xl font-bold text-emerald-800">{formatCurrency((hasActiveFilters ? filteredStats.contributions : totalContributions) || 0)}</p>
            </div>
            <div className="bg-red-50 border border-red-100 rounded-2xl p-4 flex flex-col justify-between relative overflow-hidden">
              <div className="absolute top-0 right-0 p-3 opacity-10"><ArrowDownCircle className="w-12 h-12 text-red-600" /></div>
              <p className="text-xs font-semibold text-red-700 uppercase tracking-wide mb-1">Total Gastos</p>
              <p className="text-xl font-bold text-red-800">{formatCurrency((hasActiveFilters ? filteredStats.expenses : totalExpenses) || 0)}</p>
            </div>
          </div>
        )}

        {/* HINT de selección (solo aparece cuando hay items) */}
        {!isSelectionMode && filteredTransactions.length > 0 && (
          <p className="text-xs text-gray-400 text-center mb-3 select-none">
            Mantén presionado un movimiento para seleccionarlo
          </p>
        )}

        {/* LISTA DE TRANSACCIONES */}
        <div className="space-y-6">
          {loading ? (
            <div className="flex justify-center py-16">
              <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
            </div>
          ) : Object.keys(groupedTransactions).length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center opacity-60">
              <p className="text-gray-500 text-sm">No se encontraron movimientos</p>
            </div>
          ) : (
            Object.entries(groupedTransactions)
              .sort((a, b) => new Date(b[0] + 'T12:00:00').getTime() - new Date(a[0] + 'T12:00:00').getTime())
              .map(([dateKey, groupItems]) => {
                const [year, month, day] = dateKey.split('-').map(Number);
                const headerDate = new Date(year, month - 1, day);
                return (
                  <div key={dateKey}>
                    <div
                      style={{ top: headerHidden ? 0 : spacerHeight }}
                      className="flex items-center justify-between sticky z-20 bg-gray-50/95 backdrop-blur-sm py-1.5 mb-2 transition-[top] duration-300 ease-in-out"
                    >
                      <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                        {format(headerDate, "EEEE, d 'de' MMMM", { locale: es })}
                      </h3>
                      {(() => {
                        const net = groupItems.reduce((sum, t) => sum + cashEffect(t), 0);
                        return (
                          <span className={cn(
                            'text-xs font-bold tabular-nums',
                            net > 0 ? 'text-emerald-600' : net < 0 ? 'text-red-500' : 'text-gray-400',
                          )}>
                            {net > 0 ? '+' : ''}{formatCurrency(net)}
                          </span>
                        );
                      })()}
                    </div>
                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                      {/* Header tabla desktop */}
                      <div className="hidden lg:grid lg:grid-cols-[auto_1fr_180px_150px_120px_140px] gap-4 px-4 py-3 bg-gray-50 border-b border-gray-100 text-xs font-bold text-gray-500 uppercase tracking-wider">
                        <div className="w-10" />
                        <div>Descripción</div>
                        <div>Proyecto</div>
                        <div>Categoría</div>
                        <div className="text-center">Detalle</div>
                        <div className="text-right">Monto</div>
                      </div>
                      <div className="divide-y divide-gray-50">
                        {groupItems.map(t => {
                          const isExpense = t.type === 'expense';
                          const isLoan = isLoanType(t.type);
                          const isSelected = selectedIds.has(t.id);
                          return (
                            <button
                              key={t.id}
                              onClick={() => handleItemClick(t)}
                              onTouchStart={() => startLongPress(t.id)}
                              onTouchEnd={cancelLongPress}
                              onTouchMove={cancelLongPress}
                              onMouseDown={() => startLongPress(t.id)}
                              onMouseUp={cancelLongPress}
                              onMouseLeave={cancelLongPress}
                              onContextMenu={e => e.preventDefault()}
                              className={cn(
                                'w-full p-3.5 lg:px-4 lg:py-3 flex lg:grid lg:grid-cols-[auto_1fr_180px_150px_120px_140px] items-center gap-3 lg:gap-4 transition-colors text-left select-none',
                                isSelectionMode && isSelected ? 'bg-blue-50' : 'hover:bg-gray-50 active:bg-gray-100',
                              )}
                            >
                              {/* Icono / Checkbox */}
                              <div className={cn(
                                'w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 transition-all',
                                isSelectionMode
                                  ? isSelected ? 'bg-blue-500' : 'bg-white border-2 border-gray-300'
                                  : isExpense ? 'bg-red-50 text-red-500' : isLoan ? 'bg-indigo-50 text-indigo-500' : 'bg-emerald-50 text-emerald-500',
                              )}>
                                {isSelectionMode
                                  ? isSelected && <Check className="w-5 h-5 text-white" />
                                  : isExpense ? <ArrowDownCircle className="w-5 h-5" />
                                  : t.type === 'loan' ? <HandCoins className="w-5 h-5" />
                                  : t.type === 'loan_repayment' ? <Undo2 className="w-5 h-5" />
                                  : <Wallet className="w-5 h-5" />}
                              </div>

                              {/* Descripción */}
                              <div className="flex-1 min-w-0 lg:flex-none">
                                <p className="text-sm font-semibold text-gray-900 truncate flex items-center gap-1.5">
                                  <span className="truncate">{t.description}</span>
                                  {t.hasReceipt && <Paperclip className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" aria-label="Tiene recibo adjunto" />}
                                </p>
                                <div className="flex items-center gap-2 text-xs text-gray-500 mt-0.5 lg:hidden">
                                  <span className="truncate max-w-[100px]">{t.project}</span>
                                  {isExpense && t.categoryName !== 'N/A' && (
                                    <>
                                      <span className="w-1 h-1 bg-gray-300 rounded-full" />
                                      <span className="text-purple-600 bg-purple-50 px-1.5 py-0.5 rounded text-xs font-medium">{t.categoryName}</span>
                                    </>
                                  )}
                                </div>
                              </div>

                              {/* Columnas desktop */}
                              <div className="hidden lg:block text-sm text-gray-600 truncate">{t.project}</div>
                              <div className="hidden lg:block">
                                {isExpense && t.categoryName !== 'N/A'
                                  ? <span className="inline-block text-xs text-purple-600 bg-purple-50 px-2 py-1 rounded-md font-medium truncate max-w-full">{t.categoryName}</span>
                                  : <span className="text-xs text-gray-400">—</span>}
                              </div>
                              <div className="hidden lg:block text-center text-xs text-gray-500">
                                {t.quantity && t.unitPrice
                                  ? <span className="font-medium">{t.quantity} × {formatCurrency(t.unitPrice)}</span>
                                  : <span className="text-gray-400">{format(t.date, 'HH:mm')}</span>}
                              </div>

                              {/* Monto + saldo en caja tras el movimiento */}
                              <div className="text-right flex-shrink-0">
                                <p className={cn('text-sm lg:text-base font-bold tabular-nums', isLoan ? 'text-indigo-700' : isExpense ? 'text-gray-900' : 'text-emerald-600')}>
                                  {cashEffect(t) < 0 ? '-' : '+'}{formatCurrency(t.amount || 0)}
                                </p>
                                {(() => {
                                  const boxAfter = runningBalanceById.get(t.id);
                                  return boxAfter !== undefined ? (
                                    <p className="text-xs mt-0.5 text-gray-500 tabular-nums">
                                      Caja: <span className={cn('font-semibold', boxAfter < 0 ? 'text-red-600' : 'text-gray-700')}>{formatCurrency(boxAfter)}</span>
                                    </p>
                                  ) : null;
                                })()}
                                <p className="text-xs text-gray-400 mt-0.5 lg:hidden">
                                  {t.quantity && t.unitPrice
                                    ? <span>{t.quantity} × {formatCurrency(t.unitPrice)}</span>
                                    : format(t.date, 'HH:mm')}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })
          )}
        </div>
      </div>

      {/* FAB */}
      {!isSelectionMode && (
        <div className="fixed bottom-[calc(5rem_+_env(safe-area-inset-bottom))] right-6 z-40 flex flex-col items-end gap-3">
          {isFabOpen && (
            <div className="flex flex-col items-end gap-3 animate-in slide-in-from-bottom-4 fade-in duration-200 mb-1">
              <button onClick={() => { setShowContributionForm(true); setIsFabOpen(false); }} className="flex items-center gap-3 pr-1">
                <span className="bg-white text-gray-700 text-xs font-semibold px-2 py-1 rounded-md shadow-sm border border-gray-100">Nuevo Aporte</span>
                <div className="w-10 h-10 rounded-full bg-emerald-500 text-white shadow-lg flex items-center justify-center hover:bg-emerald-600 transition-colors"><Plus className="w-6 h-6" /></div>
              </button>
              {!collaborator && (
                <button onClick={() => { setLoanForm({ type: 'loan' }); setIsFabOpen(false); }} className="flex items-center gap-3 pr-1">
                  <span className="bg-white text-gray-700 text-xs font-semibold px-2 py-1 rounded-md shadow-sm border border-gray-100">Préstamo recibido</span>
                  <div className="w-10 h-10 rounded-full bg-indigo-500 text-white shadow-lg flex items-center justify-center hover:bg-indigo-600 transition-colors"><HandCoins className="w-5 h-5" /></div>
                </button>
              )}
              {!collaborator && (
                <button onClick={() => { setShowExpenseForm(true); setIsFabOpen(false); }} className="flex items-center gap-3 pr-1">
                  <span className="bg-white text-gray-700 text-xs font-semibold px-2 py-1 rounded-md shadow-sm border border-gray-100">Registrar Gasto</span>
                  <div className="w-10 h-10 rounded-full bg-red-500 text-white shadow-lg flex items-center justify-center hover:bg-red-600 transition-colors"><Minus className="w-6 h-6" /></div>
                </button>
              )}
              {!collaborator && (
                <button onClick={() => navigate('/obra/trabajadores')} className="flex items-center gap-3 pr-1">
                  <span className="bg-white text-gray-700 text-xs font-semibold px-2 py-1 rounded-md shadow-sm border border-gray-100">Trabajadores</span>
                  <div className="w-10 h-10 rounded-full bg-orange-500 text-white shadow-lg flex items-center justify-center hover:bg-orange-600 transition-colors"><HardHat className="w-5 h-5" /></div>
                </button>
              )}
            </div>
          )}
          <button
            onClick={() => setIsFabOpen(!isFabOpen)}
            className={cn('w-14 h-14 rounded-full shadow-xl flex items-center justify-center transition-all duration-300 active:scale-95 bg-gray-900 text-white', isFabOpen && 'rotate-45')}
          >
            <Plus className="w-7 h-7" />
          </button>
        </div>
      )}

      {showFilters && (
        <div role="dialog" aria-modal="true" aria-label="Filtrar movimientos" className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowFilters(false)} />
              <div className="relative bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 pb-[calc(1.25rem_+_env(safe-area-inset-bottom))] max-h-[calc(100dvh-3rem)] overflow-y-auto animate-in slide-in-from-bottom-10 duration-200">
<h2 className="text-lg font-bold text-gray-900 mb-3">Filtrar movimientos</h2>
                <div className="grid grid-cols-2 gap-2 mb-2">
                  <select value={filterType} onChange={e => setFilterType(e.target.value as any)} className="bg-gray-50 text-sm border border-gray-200 rounded-lg px-2 py-2 focus:ring-2 focus:ring-blue-500 outline-none">
                    <option value="all">Todos los tipos</option>
                    <option value="contribution">Solo Aportes</option>
                    <option value="expense">Solo Gastos</option>
                    <option value="loans">Préstamos y devoluciones</option>
                  </select>
                  <select value={filterProject} onChange={e => setFilterProject(e.target.value)} className="bg-gray-50 text-sm border border-gray-200 rounded-lg px-2 py-2 focus:ring-2 focus:ring-blue-500 outline-none">
                    <option value="all">Todos los proy.</option>
                    {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                {(filterType === 'all' || filterType === 'expense') && (
                  <select value={filterCategory} onChange={e => setFilterCategory(e.target.value)} className="w-full bg-gray-50 text-sm border border-gray-200 rounded-lg px-2 py-2 mb-2 focus:ring-2 focus:ring-blue-500 outline-none">
                    <option value="all">Todas las categorías</option>
                    {groupedCategories.map((group, idx) =>
                      group.group
                        ? <optgroup key={group.group.id} label={group.group.name}>{group.items.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
                        : <optgroup key={`orphan-${idx}`} label="Sin grupo">{group.items.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
                    )}
                  </select>
                )}
                {/* Rango de fechas */}
                <div className="grid grid-cols-2 gap-2 mb-2">
                  <div>
                    <label className="text-xs font-semibold text-gray-500 block mb-1 ml-1">Desde</label>
                    <input
                      type="date"
                      value={filterDateFrom}
                      max={filterDateTo || undefined}
                      onChange={e => setFilterDateFrom(e.target.value)}
                      className="w-full bg-gray-50 text-sm border border-gray-200 rounded-lg px-2 py-2 focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-500 block mb-1 ml-1">Hasta</label>
                    <input
                      type="date"
                      value={filterDateTo}
                      min={filterDateFrom || undefined}
                      onChange={e => setFilterDateTo(e.target.value)}
                      className="w-full bg-gray-50 text-sm border border-gray-200 rounded-lg px-2 py-2 focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                </div>
                <button
                  onClick={handleExportCsv}
                  className="w-full min-h-11 flex items-center justify-center gap-1.5 py-2 text-sm font-semibold text-emerald-700 bg-emerald-50 rounded-lg mb-1 hover:bg-emerald-100 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" /> Exportar a Excel (CSV) · {filteredTransactions.length} mov.
                </button>
                {hasActiveFilters && (
                  <button onClick={() => { setFilterType('all'); setFilterProject('all'); setFilterCategory('all'); setSearchTerm(''); setFilterDateFrom(''); setFilterDateTo(''); }} className="w-full flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium text-red-500 bg-red-50 rounded-lg mt-1">
                    <Trash2 className="w-3 h-3" /> Limpiar todo
                  </button>
                )}
              <button onClick={() => setShowFilters(false)} className="w-full min-h-[52px] mt-2 bg-gray-900 text-white rounded-xl font-bold">Ver {filteredTransactions.length} movimientos</button>
</div>
        </div>
      )}

      {/* ── MENÚ BULK (bottom sheet) ── */}
      {bulkAction === 'menu' && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setBulkAction('none')} />
          <div className="relative bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[calc(100dvh-5rem)] sm:max-h-[90dvh] overflow-y-auto animate-in slide-in-from-bottom-10 duration-300">
            <div className="w-10 h-1.5 bg-gray-200 rounded-full mx-auto mt-3 mb-1" />
            <p className="px-5 pt-3 pb-2 text-xs font-bold text-gray-400 uppercase tracking-wider">
              Acciones en lote · {selectedIds.size} transacciones
            </p>
            <div className="divide-y divide-gray-50 px-3 pb-3">
              <button
                onClick={() => { setBulkAction('category'); setBulkCategoryId(''); setBulkCategoryName(''); setBulkError(''); }}
                className="w-full flex items-center gap-4 px-3 py-4 rounded-2xl hover:bg-gray-50 transition-colors"
              >
                <div className="w-11 h-11 rounded-2xl bg-purple-100 flex items-center justify-center flex-shrink-0">
                  <Tag className="w-5 h-5 text-purple-600" />
                </div>
                <div className="text-left">
                  <p className="font-semibold text-gray-800">Cambiar Categoría</p>
                  <p className="text-xs text-gray-400">Asignar la misma categoría a todas</p>
                </div>
              </button>
              <button
                onClick={() => { setBulkAction('activity'); setBulkStageId(''); setBulkStageName(''); setBulkActivityId(''); setBulkActivityName(''); setBulkError(''); }}
                className="w-full flex items-center gap-4 px-3 py-4 rounded-2xl hover:bg-gray-50 transition-colors"
              >
                <div className="w-11 h-11 rounded-2xl bg-orange-100 flex items-center justify-center flex-shrink-0">
                  <HardHat className="w-5 h-5 text-orange-600" />
                </div>
                <div className="text-left">
                  <p className="font-semibold text-gray-800">Cambiar Etapa y Actividad</p>
                  <p className="text-xs text-gray-400">Asociar a la misma actividad de obra</p>
                </div>
              </button>
            </div>
            <div className="px-5 pb-5">
              <button onClick={() => setBulkAction('none')} className="w-full py-3 text-sm font-semibold text-gray-500 bg-gray-100 rounded-2xl hover:bg-gray-200 transition-colors">
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL BULK CATEGORÍA ── */}
      {bulkAction === 'category' && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setBulkAction('menu')} />
          <div className="relative bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[calc(100dvh-5rem)] sm:max-h-[90dvh] overflow-y-auto animate-in slide-in-from-bottom-10 duration-300">
            <div className="w-10 h-1.5 bg-gray-200 rounded-full mx-auto mt-3 mb-4" />
            <div className="px-5 pb-5">
              <div className="flex items-center gap-3 mb-5">
                <div className="w-10 h-10 rounded-2xl bg-purple-100 flex items-center justify-center">
                  <Tag className="w-5 h-5 text-purple-600" />
                </div>
                <div>
                  <h2 className="font-bold text-gray-900">Cambiar Categoría</h2>
                  <p className="text-xs text-gray-400">
                    {selectedExpenseIds.length} gasto{selectedExpenseIds.length !== 1 ? 's' : ''} afectado{selectedExpenseIds.length !== 1 ? 's' : ''}
                    {selectedIds.size > selectedExpenseIds.length && (
                      <span className="text-amber-500"> · {selectedIds.size - selectedExpenseIds.length} ingreso{selectedIds.size - selectedExpenseIds.length !== 1 ? 's' : ''} ignorado{selectedIds.size - selectedExpenseIds.length !== 1 ? 's' : ''}</span>
                    )}
                  </p>
                </div>
              </div>
              <CategorySelector
                categories={categories.filter(c => !c.isGroup)}
                value={bulkCategoryId}
                onChange={(id) => {
                  const cat = categories.find(c => c.id === id);
                  setBulkCategoryId(id);
                  setBulkCategoryName(cat?.name ?? '');
                  setBulkError('');
                }}
                placeholder="Seleccionar categoría..."
              />
              {bulkError && <p className="text-xs text-red-500 mt-2">{bulkError}</p>}
              <div className="flex gap-3 mt-5">
                <button onClick={() => setBulkAction('menu')} className="flex-1 py-3 text-sm font-semibold text-gray-500 bg-gray-100 rounded-2xl">
                  Atrás
                </button>
                <button
                  onClick={handleBulkCategory}
                  disabled={isBulkSaving || !bulkCategoryId}
                  className="flex-1 py-3 text-sm font-bold text-white bg-purple-600 rounded-2xl hover:bg-purple-700 disabled:opacity-50 transition-colors"
                >
                  {isBulkSaving ? 'Guardando...' : 'Aplicar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL BULK ACTIVIDAD ── */}
      {bulkAction === 'activity' && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setBulkAction('menu')} />
          <div className="relative bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[calc(100dvh-5rem)] sm:max-h-[90dvh] overflow-y-auto animate-in slide-in-from-bottom-10 duration-300">
            <div className="w-10 h-1.5 bg-gray-200 rounded-full mx-auto mt-3 mb-4" />
            <div className="px-5 pb-5">
              <div className="flex items-center gap-3 mb-5">
                <div className="w-10 h-10 rounded-2xl bg-orange-100 flex items-center justify-center">
                  <HardHat className="w-5 h-5 text-orange-600" />
                </div>
                <div>
                  <h2 className="font-bold text-gray-900">Cambiar Etapa y Actividad</h2>
                  <p className="text-xs text-gray-400">
                    {selectedExpenseIds.length} gasto{selectedExpenseIds.length !== 1 ? 's' : ''} afectado{selectedExpenseIds.length !== 1 ? 's' : ''}
                    {selectedIds.size > selectedExpenseIds.length && (
                      <span className="text-amber-500"> · {selectedIds.size - selectedExpenseIds.length} ingreso{selectedIds.size - selectedExpenseIds.length !== 1 ? 's' : ''} ignorado{selectedIds.size - selectedExpenseIds.length !== 1 ? 's' : ''}</span>
                    )}
                  </p>
                </div>
              </div>
              <ActivitySelector
                stages={stages}
                activities={activities}
                selectedStageId={bulkStageId}
                selectedActivityId={bulkActivityId}
                onStageChange={(id, name) => { setBulkStageId(id); setBulkStageName(name); setBulkActivityId(''); setBulkActivityName(''); setBulkError(''); }}
                onActivityChange={(id, name) => { setBulkActivityId(id); setBulkActivityName(name); setBulkError(''); }}
              />
              {bulkError && <p className="text-xs text-red-500 mt-2">{bulkError}</p>}
              <button
                onClick={handleBulkClearActivity}
                disabled={isBulkSaving}
                className="w-full mt-4 py-2.5 text-xs font-semibold text-gray-500 border border-gray-200 rounded-2xl hover:bg-gray-50 transition-colors disabled:opacity-50"
              >
                Quitar asociación de obra a todas
              </button>
              <div className="flex gap-3 mt-3">
                <button onClick={() => setBulkAction('menu')} className="flex-1 py-3 text-sm font-semibold text-gray-500 bg-gray-100 rounded-2xl">
                  Atrás
                </button>
                <button
                  onClick={handleBulkActivity}
                  disabled={isBulkSaving || !bulkActivityId}
                  className="flex-1 py-3 text-sm font-bold text-white bg-orange-500 rounded-2xl hover:bg-orange-600 disabled:opacity-50 transition-colors"
                >
                  {isBulkSaving ? 'Guardando...' : 'Aplicar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Resumen del movimiento; queda debajo del formulario al editar */}
      {detailTransaction && (
        <TransactionDetail
          transaction={detailTransaction}
          transactions={transactions}
          users={users}
          boxAfter={runningBalanceById.get(detailTransaction.id)}
          editHint={detailEditHint}
          duplicateHint={detailDuplicateHint}
          onClose={() => setDetailId(null)}
          onEdit={handleDetailEdit}
          onDuplicate={handleDetailDuplicate}
          onOpen={setDetailId}
        />
      )}

      {/* Modales normales */}
      {showContributionForm && (
        <ContributionForm
          onClose={handleCloseContributionForm}
          transactionToEdit={transactionToEdit?.type === 'contribution' ? transactionToEdit : undefined}
          duplicateFrom={duplicateSource?.transaction.type === 'contribution' ? duplicateSource.transaction : undefined}
        />
      )}
      {showExpenseForm && (
        <TransactionForm
          onClose={handleCloseExpenseForm}
          transactionToEdit={transactionToEdit?.type === 'expense' ? transactionToEdit : undefined}
          duplicateFrom={duplicateSource?.transaction.type === 'expense' ? duplicateSource.transaction : undefined}
          duplicatePaymentSource={duplicateSource?.paymentSource}
          duplicateLender={duplicateSource?.lender}
        />
      )}
      {loanForm && (
        <LoanForm
          type={loanForm.type}
          editing={loanForm.editing}
          duplicateFrom={loanForm.duplicateFrom}
          onClose={() => setLoanForm(null)}
        />
      )}
    </div>
  );
}
