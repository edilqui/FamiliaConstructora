import { FormEvent, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import AmountInput from '../AmountInput';
import FormError from '../FormError';
import Sheet, { SheetFooter, inputClass, labelClass, primaryButton } from './Sheet';
import { dayKey, rateOn } from '../../lib/workers';
import { addUndatedDays } from '../../services/workerService';
import { useAuthStore } from '../../store/useAuthStore';
import { toast } from '../../store/useToastStore';
import type { Worker } from '../../types';

export default function UndatedDaysForm({ worker, onClose }: { worker: Worker; onClose: () => void }) {
  const user = useAuthStore((state) => state.user);
  const today = dayKey(new Date());
  const [count, setCount] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || !user) return;
    const days = parseFloat(count.replace(',', '.'));
    const value = Math.round(parseFloat(amount) || 0);
    if (!days || days <= 0) return setError('Escribe cuántos días se le deben');
    if (value <= 0) return setError('Escribe el valor total');
    setSaving(true);
    try {
      await addUndatedDays(worker, { count: days, amount: value, date: today, note: note.trim() }, user);
      toast('Días agregados');
      onClose();
    } catch (err) {
      console.error('Error al agregar días:', err);
      setError('Error al guardar. Intenta nuevamente.');
      setSaving(false);
    }
  };

  return (
    <Sheet title="Días sin fecha exacta" subtitle={worker.name} dirty={!saving && (count !== '' || amount !== '')} onClose={onClose}>
      <form onSubmit={handleSubmit} className="p-5 space-y-5">
        <p className="text-sm text-gray-600">Para días que se le deben y no recuerdan cuáles fueron. Si saben la fecha, mejor márquenla en la semana.</p>
        <div>
          <label className={labelClass} htmlFor="worker-count">¿Cuántos días?</label>
          <input
            id="worker-count" type="text" inputMode="decimal" value={count} placeholder="Ej: 3" className={inputClass}
            onChange={(e) => {
              setCount(e.target.value);
              const days = parseFloat(e.target.value.replace(',', '.'));
              setAmount(days > 0 ? String(Math.round(days * rateOn(worker.rates, today))) : '');
            }}
          />
        </div>
        <div>
          <label className={labelClass}>Valor total</label>
          <AmountInput value={amount} onChange={setAmount} placeholder="0" aria-label="Valor total" className={inputClass} />
        </div>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota, ej: días de noviembre" aria-label="Nota" className={inputClass} />
        <SheetFooter>
          <FormError message={error} />
          <button type="submit" disabled={saving} className={primaryButton}>
            {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />} Agregar
          </button>
        </SheetFooter>
      </form>
    </Sheet>
  );
}
