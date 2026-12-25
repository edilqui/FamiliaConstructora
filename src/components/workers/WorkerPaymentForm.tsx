import { FormEvent, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Check, Loader2 } from 'lucide-react';
import AmountInput from '../AmountInput';
import FormError from '../FormError';
import PlaceFields, { placeOf, storedPlace } from './PlaceFields';
import Sheet, { SheetFooter, chipClass, inputClass, labelClass, primaryButton } from './Sheet';
import { useDashboardData } from '../../hooks/useDashboardData';
import { lenderKey, summarizeLoans } from '../../lib/loans';
import { formatCurrency } from '../../lib/utils';
import { dayKey, dayToDate, paymentDescription, type WorkerSummary } from '../../lib/workers';
import { payWorker, type PaymentSource } from '../../services/workerService';
import { useAuthStore } from '../../store/useAuthStore';
import { toast } from '../../store/useToastStore';
import type { WorkDay } from '../../types';

interface WorkerPaymentFormProps {
  summary: WorkerSummary;
  workDays: WorkDay[];
  mode: 'pay' | 'advance';
  onClose: () => void;
}

export default function WorkerPaymentForm({ summary, workDays, mode, onClose }: WorkerPaymentFormProps) {
  const { worker, balance, owedDays } = summary;
  const { users, projects, categories, transactions, totalInBox, loading } = useDashboardData();
  const user = useAuthStore((state) => state.user);
  const asContribution = worker.kind === 'contribution';

  const [amount, setAmount] = useState(mode === 'pay' && balance > 0 ? String(balance) : '');
  const [date, setDate] = useState(dayKey(new Date()));
  const [notes, setNotes] = useState('');
  const [sourceKind, setSourceKind] = useState<PaymentSource['kind']>('box');
  const [payerId, setPayerId] = useState(user?.id ?? '');
  const [lender, setLender] = useState('');
  const [place, setPlace] = useState(() => {
    const latest = workDays.filter((d) => d.workerId === worker.id && d.projectId).sort((a, b) => b.date.localeCompare(a.date))[0]
      ?? workDays.filter((d) => d.projectId).sort((a, b) => b.date.localeCompare(a.date))[0];
    return placeOf(latest, '');
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const lenders = useMemo(() => {
    const known = summarizeLoans(transactions).lenders.map((l) => ({ name: l.name, userId: l.userId }));
    const rest = users.filter((u) => !known.some((l) => lenderKey(l.name) === lenderKey(u.name)));
    return [...known, ...rest.map((u) => ({ name: u.name, userId: u.id }))];
  }, [transactions, users]);

  const value = Math.round(parseFloat(amount) || 0);
  const after = balance - value;
  const title = asContribution ? 'Anotar como aporte' : mode === 'pay' ? `Pagar a ${worker.name}` : `Adelanto a ${worker.name}`;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || !user) return;
    setError('');
    if (loading) return setError('Cargando datos. Intenta en un momento.');
    if (value <= 0) return setError('Ingresa un monto válido');
    if (asContribution && value > balance) return setError(`${worker.name} solo tiene ${formatCurrency(balance)} por anotar`);
    if (date > dayKey(new Date())) return setError('La fecha no puede ser futura');
    const project = projects.find((p) => p.id === place.projectId);
    if (!project) return setError('Elige el proyecto');
    const category = categories.find((c) => !c.isGroup && lenderKey(c.name) === 'jornales');
    if (!category) return setError('Falta la categoría "Jornales". Créala en Ajustes → Categorías.');

    let source: PaymentSource = { kind: 'box' };
    const payer = users.find((u) => u.id === (asContribution ? worker.userId : payerId));
    if (asContribution || sourceKind === 'pocket') {
      if (!payer) return setError('¿Quién lo pagó de su bolsillo?');
      source = { kind: 'pocket', payer };
    } else if (sourceKind === 'loan') {
      const name = lender.trim().replace(/\s+/g, ' ');
      if (!name) return setError('¿Quién prestó la plata?');
      const known = lenders.find((l) => lenderKey(l.name) === lenderKey(name));
      source = { kind: 'loan', lenderName: known?.name ?? name, lenderUserId: known?.userId ?? null };
    }

    setSaving(true);
    try {
      const now = new Date();
      const when = dayToDate(date);
      if (date === dayKey(now)) when.setHours(now.getHours(), now.getMinutes());
      else when.setHours(12);
      await payWorker({
        worker, amount: value, notes: notes.trim(), date: when, source, category, project,
        description: mode === 'advance' ? `Adelanto a ${worker.name}` : paymentDescription(worker.name, owedDays),
        ...storedPlace(place),
      }, user);
      toast(asContribution ? `Quedó como aporte de ${worker.name}` : mode === 'pay' ? 'Pago registrado' : 'Adelanto registrado');
      onClose();
    } catch (err) {
      console.error('Error al pagar al trabajador:', err);
      setError('Error al guardar. Intenta nuevamente.');
      setSaving(false);
    }
  };

  return (
    <Sheet title={title} subtitle={asContribution ? worker.name : undefined} dirty={!saving && (value !== (mode === 'pay' && balance > 0 ? balance : 0) || notes !== '')} onClose={onClose}>
      <form onSubmit={handleSubmit} className="p-5 space-y-5">
        <div className="bg-gray-50 rounded-xl p-3 text-sm text-gray-700">
          {balance > 0
            ? <>{asContribution ? 'Trabajo por anotar' : 'Se le debe'}: <strong>{formatCurrency(balance)}</strong></>
            : balance < 0 ? <>Ya recibió por adelantado: <strong>{formatCurrency(-balance)}</strong></>
            : 'Está al día: no se le debe nada.'}
          {mode === 'pay' && owedDays.length > 0 && (
            <p className="text-xs text-gray-500 mt-1">
              {owedDays.map((d) => (d.status === 'undated' ? `${d.count} sin fecha` : format(dayToDate(d.date), 'EEE d', { locale: es }))).join(' · ')}
            </p>
          )}
        </div>

        <div>
          <label className={labelClass}>{asContribution ? 'Valor de su trabajo' : 'Monto que se le entrega'}</label>
          <AmountInput value={amount} onChange={setAmount} placeholder="0" aria-label="Monto" autoFocus={mode === 'advance'} className={`${inputClass} text-2xl font-bold`} />
          {!asContribution && value > 0 && after !== 0 && (
            <p className={`text-xs font-medium mt-1.5 ml-1 ${after > 0 ? 'text-gray-600' : 'text-amber-700'}`}>
              {after > 0 ? `Se le seguirán debiendo ${formatCurrency(after)}.` : `Quedan ${formatCurrency(-after)} por adelantado: se descuentan de sus próximos días.`}
            </p>
          )}
        </div>

        {asContribution ? (
          <p className="text-xs text-gray-600 leading-relaxed">Queda como gasto de la obra y como aporte de {worker.name} por el mismo valor. No sale plata de la caja.</p>
        ) : (
          <div>
            <p className={labelClass}>¿De dónde sale la plata?</p>
            <div className="flex flex-wrap gap-2">
              {([['box', 'Caja común'], ['pocket', 'Bolsillo de alguien'], ['loan', 'Un préstamo']] as const).map(([id, label]) => (
                <button key={id} type="button" aria-pressed={sourceKind === id} onClick={() => setSourceKind(id)} className={chipClass(sourceKind === id)}>{label}</button>
              ))}
            </div>
            {sourceKind === 'box' && (
              <p className={`text-xs mt-2 ml-1 ${value > totalInBox ? 'text-red-600 font-medium' : 'text-gray-500'}`}>En la caja hay {formatCurrency(totalInBox)}.</p>
            )}
            {sourceKind === 'pocket' && (
              <div className="mt-3">
                <p className="text-xs text-gray-600 mb-2">¿Quién lo pagó? Queda como aporte suyo.</p>
                <div className="flex flex-wrap gap-2">
                  {users.map((u) => <button key={u.id} type="button" aria-pressed={payerId === u.id} onClick={() => setPayerId(u.id)} className={chipClass(payerId === u.id)}>{u.name}</button>)}
                </div>
              </div>
            )}
            {sourceKind === 'loan' && (
              <div className="mt-3">
                <p className="text-xs text-gray-600 mb-2">¿Quién la prestó? El grupo se la queda debiendo.</p>
                <div className="flex flex-wrap gap-2 mb-2">
                  {lenders.slice(0, 8).map((l) => <button key={l.name} type="button" aria-pressed={lenderKey(lender) === lenderKey(l.name)} onClick={() => setLender(l.name)} className={chipClass(lenderKey(lender) === lenderKey(l.name))}>{l.name}</button>)}
                </div>
                <input value={lender} onChange={(e) => setLender(e.target.value)} placeholder="U otro nombre" aria-label="Quién prestó" className={inputClass} />
              </div>
            )}
          </div>
        )}

        <PlaceFields projects={projects} value={place} onChange={setPlace} />
        <div>
          <label className={labelClass} htmlFor="worker-pay-date">Fecha</label>
          <input id="worker-pay-date" type="date" value={date} max={dayKey(new Date())} onChange={(e) => setDate(e.target.value)} required className={inputClass} />
        </div>
        <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notas (opcional)" aria-label="Notas" className={inputClass} />
        <SheetFooter>
          <FormError message={error} />
          <button type="submit" disabled={saving} className={primaryButton}>
            {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />}
            {asContribution ? 'Anotar aporte' : mode === 'pay' ? 'Registrar pago' : 'Registrar adelanto'}
          </button>
        </SheetFooter>
      </form>
    </Sheet>
  );
}
