import { FormEvent, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import AmountInput from '../AmountInput';
import FormError from '../FormError';
import Sheet, { SheetFooter, chipClass, inputClass, labelClass, primaryButton } from './Sheet';
import { lenderKey } from '../../lib/loans';
import { dayKey, rateOn, weekOf } from '../../lib/workers';
import { createWorker, updateWorker } from '../../services/workerService';
import { useAuthStore } from '../../store/useAuthStore';
import { toast } from '../../store/useToastStore';
import type { User, WorkDay, Worker, WorkerKind } from '../../types';

interface WorkerFormProps {
  editing?: Worker;
  workers: Worker[];
  workDays: WorkDay[];
  users: User[];
  onClose: () => void;
}

export default function WorkerForm({ editing, workers, workDays, users, onClose }: WorkerFormProps) {
  const user = useAuthStore((state) => state.user);
  const today = dayKey(new Date());
  const currentRate = editing ? rateOn(editing.rates, today) : 0;
  const [name, setName] = useState(editing?.name ?? '');
  const [rate, setRate] = useState(currentRate ? String(currentRate) : '');
  const [rateFrom, setRateFrom] = useState(editing ? today : weekOf(new Date())[0]);
  const [kind, setKind] = useState<WorkerKind>(editing?.kind ?? 'paid');
  const [userId, setUserId] = useState(editing?.userId ?? '');
  const [allowsExtras, setAllowsExtras] = useState(editing?.allowsExtras ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const value = Math.round(parseFloat(rate) || 0);
  const showDate = !editing || value !== currentRate;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || !user) return;
    setError('');
    const cleanName = name.trim().replace(/\s+/g, ' ');
    if (!cleanName) return setError('Escribe el nombre');
    const same = workers.find((w) => w.id !== editing?.id && lenderKey(w.name) === lenderKey(cleanName));
    if (same) return setError(same.active ? `Ya existe ${same.name}` : `${same.name} ya está en "Ya no trabajan". Puedes volver a activarlo ahí.`);
    if (value <= 0) return setError('Escribe cuánto se le paga por día');
    if (kind === 'contribution' && !userId) return setError('¿A nombre de quién queda el aporte?');

    setSaving(true);
    try {
      const input = { name: cleanName, kind, userId: kind === 'contribution' ? userId : null, allowsExtras, rate: value, rateFrom };
      if (editing) await updateWorker(editing, input, workDays, user);
      else await createWorker(input, user);
      toast(editing ? 'Cambios guardados' : `${cleanName} agregado`);
      onClose();
    } catch (err) {
      console.error('Error al guardar el trabajador:', err);
      setError('Error al guardar. Intenta nuevamente.');
      setSaving(false);
    }
  };

  return (
    <Sheet title={editing ? `Editar a ${editing.name}` : 'Agregar trabajador'} dirty={!saving && (name !== (editing?.name ?? '') || value !== currentRate || kind !== (editing?.kind ?? 'paid'))} onClose={onClose}>
      <form onSubmit={handleSubmit} className="p-5 space-y-5">
        <div>
          <label className={labelClass} htmlFor="worker-name">Nombre</label>
          <input id="worker-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej: Dago" autoFocus={!editing} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Pago por día completo</label>
          <AmountInput value={rate} onChange={setRate} placeholder="0" aria-label="Pago por día" className={inputClass} />
        </div>
        {showDate && (
          <div>
            <label className={labelClass} htmlFor="worker-from">{editing ? 'El nuevo valor rige desde' : 'Trabaja desde'}</label>
            <input id="worker-from" type="date" value={rateFrom} onChange={(e) => setRateFrom(e.target.value)} required className={inputClass} />
            {editing && <p className="text-xs text-gray-500 mt-1.5 ml-1">Los días anteriores no cambian. Los ya anotados desde esa fecha se corrigen.</p>}
          </div>
        )}
        <div>
          <p className={labelClass}>¿Cómo se le paga?</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={kind === 'paid'} onClick={() => setKind('paid')} className={chipClass(kind === 'paid')}>Con plata</button>
            <button type="button" aria-pressed={kind === 'contribution'} onClick={() => { setKind('contribution'); if (!editing) setAllowsExtras(false); }} className={chipClass(kind === 'contribution')}>Su trabajo es su aporte</button>
          </div>
          {kind === 'contribution' && (
            <select value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="Aporte a nombre de" className={`${inputClass} mt-3`}>
              <option value="">¿A nombre de quién queda?</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          )}
        </div>
        <label className="flex items-center gap-3 min-h-11 text-sm text-gray-800">
          <input type="checkbox" checked={allowsExtras} onChange={(e) => setAllowsExtras(e.target.checked)} className="w-5 h-5 accent-orange-600" />
          Recibe extra por fundición o descarga
        </label>
        <SheetFooter>
          <FormError message={error} />
          <button type="submit" disabled={saving} className={primaryButton}>
            {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />} Guardar
          </button>
        </SheetFooter>
      </form>
    </Sheet>
  );
}
