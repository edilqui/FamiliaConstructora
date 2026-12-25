import { FormEvent, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Check, Loader2 } from 'lucide-react';
import AmountInput from '../AmountInput';
import FormError from '../FormError';
import PaymentSourceFields, { resolveSource, useLenders, type SourceChoice } from './PaymentSourceFields';
import { placeOf, storedPlace } from './PlaceFields';
import Sheet, { SheetFooter, inputClass, labelClass, primaryButton } from './Sheet';
import { useDashboardData } from '../../hooks/useDashboardData';
import { lenderKey } from '../../lib/loans';
import { cn, formatCurrency } from '../../lib/utils';
import { dayKey, dayToDate, daysToMark, latestPlaceDay, payable, paymentDescription, paymentTime, type WorkerSummary } from '../../lib/workers';
import { payCrew, type WorkerPaymentInput } from '../../services/workerService';
import { useAuthStore } from '../../store/useAuthStore';
import { toast } from '../../store/useToastStore';
import type { WorkDay } from '../../types';

interface PayWeekSheetProps {
  summaries: WorkerSummary[];
  workDays: WorkDay[];
  onClose: () => void;
}

const shortDay = (key: string) => format(dayToDate(key), 'EEE d', { locale: es });

export default function PayWeekSheet({ summaries, workDays, onClose }: PayWeekSheetProps) {
  const { users, projects, categories, transactions, totalInBox, loading } = useDashboardData();
  const user = useAuthStore((state) => state.user);
  const lenders = useLenders(transactions, users);
  // Solo se guarda lo que se cambió a mano: si otra persona paga mientras tanto, los montos se actualizan solos
  const [skipped, setSkipped] = useState<string[]>([]);
  const [edited, setEdited] = useState<Record<string, string>>({});
  const [source, setSource] = useState<SourceChoice>({ kind: 'box', payerId: user?.id ?? '', lender: '' });
  const [date, setDate] = useState(dayKey(new Date()));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const rows = payable(summaries).map((s) => ({
    summary: s,
    id: s.worker.id,
    included: !skipped.includes(s.worker.id),
    text: edited[s.worker.id] ?? String(s.balance),
    value: Math.round(parseFloat(edited[s.worker.id] ?? String(s.balance)) || 0),
    place: placeOf(latestPlaceDay(s.worker.id, workDays), ''),
  }));
  const paid = rows.filter((r) => r.summary.worker.kind === 'paid');
  const partners = rows.filter((r) => r.summary.worker.kind === 'contribution');
  const chosen = rows.filter((r) => r.included);
  const chosenPaid = paid.filter((r) => r.included);
  const total = chosenPaid.reduce((s, r) => s + r.value, 0);
  const manyProjects = new Set(rows.map((r) => r.place.projectId)).size > 1;
  const missing = summaries.map((s) => ({ name: s.worker.name, dates: daysToMark(s.worker, workDays) })).filter((m) => m.dates.length > 0);

  const toggle = (id: string) => setSkipped((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || !user) return;
    setError('');
    if (loading) return setError('Cargando datos. Intenta en un momento.');
    if (chosen.length === 0) return setError('Elige al menos a una persona');
    if (date > dayKey(new Date())) return setError('La fecha no puede ser futura');
    const category = categories.find((c) => !c.isGroup && lenderKey(c.name) === 'jornales');
    if (!category) return setError('Falta la categoría "Jornales". Créala en Ajustes → Categorías.');
    const from = resolveSource(source, users, lenders);
    if (chosenPaid.length > 0 && typeof from === 'string') return setError(from);

    const when = paymentTime(date);
    const payments: WorkerPaymentInput[] = [];
    for (const { summary: { worker, balance, owedDays }, value, place } of chosen) {
      if (value <= 0) return setError(`Falta el monto de ${worker.name}`);
      const asContribution = worker.kind === 'contribution';
      if (asContribution && value > balance) return setError(`${worker.name} solo tiene ${formatCurrency(balance)} por anotar`);
      const own = asContribution ? resolveSource({ kind: 'pocket', payerId: worker.userId ?? '', lender: '' }, users, lenders) : from;
      if (typeof own === 'string') return setError(`${worker.name} no está enlazado con un integrante. Corrígelo en Editar.`);
      const project = projects.find((p) => p.id === place.projectId);
      if (!project) return setError(`No se sabe el proyecto de ${worker.name}. Págale desde su página.`);
      payments.push({
        worker, amount: value, notes: '', date: when, source: own, category: { id: category.id, name: category.name },
        project: { id: project.id, name: project.name }, description: paymentDescription(worker.name, owedDays), ...storedPlace(place),
      });
    }

    setSaving(true);
    try {
      await payCrew(payments, user);
      toast(payments.length === 1 ? 'Pago registrado' : `${payments.length} pagos registrados`);
      onClose();
    } catch (err) {
      console.error('Error al pagar la semana:', err);
      setError('No se guardó ningún pago. Intenta nuevamente.');
      setSaving(false);
    }
  };

  const renderRow = ({ summary: { worker, balance, owedDays }, id, included, text, value, place }: (typeof rows)[number]) => {
    const rest = balance - value;
    return (
      <div key={id} className={cn('border rounded-2xl p-3', included ? 'border-orange-300' : 'border-gray-200 bg-gray-50')}>
        <div className="flex items-center gap-3">
          <button type="button" role="checkbox" aria-checked={included} aria-label={`Incluir a ${worker.name}`} onClick={() => toggle(id)} className="flex-1 min-w-0 min-h-11 flex items-center justify-start gap-3 text-left">
            <span className={cn('w-6 h-6 rounded-md border-2 flex items-center justify-center flex-shrink-0', included ? 'bg-orange-600 border-orange-600 text-white' : 'bg-white border-gray-400')}>
              {included && <Check className="w-4 h-4" />}
            </span>
            <span className="min-w-0">
              <span className={cn('block font-bold truncate', included ? 'text-gray-900' : 'text-gray-500')}>{worker.name}</span>
              <span className="block text-xs text-gray-500">
                {owedDays.map((d) => (d.status === 'undated' ? `${d.count} sin fecha` : shortDay(d.date))).join(' · ')}
              </span>
            </span>
          </button>
          {included
            ? <AmountInput value={text} onChange={(v) => setEdited((all) => ({ ...all, [id]: v }))} aria-label={`Monto de ${worker.name}`} className={cn(inputClass, 'w-32 flex-shrink-0 px-3 text-right font-bold')} />
            : <span className="text-sm text-gray-500 tabular-nums">{formatCurrency(balance)}</span>}
        </div>
        {included && rest !== 0 && value > 0 && (
          <p className={cn('text-xs font-medium mt-2', rest > 0 ? 'text-gray-600' : 'text-amber-700')}>
            {rest > 0 ? `Quedarán pendientes ${formatCurrency(rest)}.` : `${formatCurrency(-rest)} más de lo que se le debe: quedan como adelanto.`}
          </p>
        )}
        {manyProjects && <p className="text-xs text-gray-500 mt-1">{projects.find((p) => p.id === place.projectId)?.name}</p>}
      </div>
    );
  };

  return (
    <Sheet title="Pagar semana" subtitle="Todo lo que se debe hasta hoy" dirty={!saving && (skipped.length > 0 || Object.keys(edited).length > 0)} onClose={onClose}>
      <form onSubmit={handleSubmit} className="p-5 space-y-5">
        {missing.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-900">
            <p className="font-semibold">Hay días sin anotar</p>
            <p className="mt-0.5">{missing.map((m) => `${m.name}: ${m.dates.length > 2 ? `${m.dates.length} días` : m.dates.map(shortDay).join(' y ')}`).join(' · ')}</p>
            <p className="text-xs mt-1">Si vinieron, anótalos antes de pagar: esos días no están incluidos.</p>
          </div>
        )}

        {rows.length === 0 && <p className="text-sm text-gray-600 text-center py-6">Todos están al día.</p>}

        {paid.length > 0 && <div className="space-y-2">{paid.map(renderRow)}</div>}
        {chosenPaid.length > 0 && (
          <PaymentSourceFields value={source} onChange={setSource} amount={total} totalInBox={totalInBox} users={users} lenders={lenders} />
        )}

        {partners.length > 0 && (
          <div className="space-y-2">
            <div>
              <p className={cn(labelClass, 'mb-0')}>Anotar como aporte</p>
              <p className="text-xs text-gray-600 ml-1">Su trabajo queda como gasto y como aporte suyo. No sale plata.</p>
            </div>
            {partners.map(renderRow)}
          </div>
        )}

        <div>
          <label className={labelClass} htmlFor="pay-week-date">Fecha</label>
          <input id="pay-week-date" type="date" value={date} max={dayKey(new Date())} onChange={(e) => setDate(e.target.value)} required className={inputClass} />
        </div>

        <SheetFooter>
          <FormError message={error} />
          <button type="submit" disabled={saving || chosen.length === 0} className={primaryButton}>
            {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />}
            {chosen.length === 0 ? 'Elige a quién pagar'
              : chosenPaid.length === 0 ? 'Anotar aporte'
              : `Pagar ${formatCurrency(total)} a ${chosenPaid.length}${chosen.length > chosenPaid.length ? ' y anotar aporte' : ''}`}
          </button>
        </SheetFooter>
      </form>
    </Sheet>
  );
}
