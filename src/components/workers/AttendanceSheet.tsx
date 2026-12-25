import { useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Check, Loader2, Users } from 'lucide-react';
import AmountInput from '../AmountInput';
import FormError from '../FormError';
import PlaceFields, { placeOf, storedPlace } from './PlaceFields';
import Sheet, { SheetFooter, chipClass, inputClass, primaryButton } from './Sheet';
import { cn, formatCurrency } from '../../lib/utils';
import { dayToDate, EXTRA_AMOUNT, EXTRA_REASONS, rateOn, workDayId, type Mark } from '../../lib/workers';
import { saveAttendance, type WorkDayDraft } from '../../services/workerService';
import { useAuthStore } from '../../store/useAuthStore';
import { toast } from '../../store/useToastStore';
import type { Project, WorkDay, Worker } from '../../types';

interface AttendanceSheetProps {
  date: string;
  workers: Worker[];
  workDays: WorkDay[];
  projects: Project[];
  onClose: () => void;
}

interface Row {
  mark: Mark | null; // null: sin anotar
  amount: string;
  extra: string;
  note: string;
}

const MARKS: { id: Mark; label: string; active: string }[] = [
  { id: 'full', label: 'Vino', active: 'bg-emerald-600 border-emerald-600 text-white' },
  { id: 'half', label: 'Medio día', active: 'bg-amber-500 border-amber-500 text-white' },
  { id: 'absent', label: 'No vino', active: 'bg-red-600 border-red-600 text-white' },
];
const REASON_SEPARATOR = ' + ';
const toNumber = (value: string) => Math.round(parseFloat(value) || 0);

export default function AttendanceSheet({ date, workers, workDays, projects, onClose }: AttendanceSheetProps) {
  const user = useAuthStore((state) => state.user);
  // Lo guardado al abrir: solo se escribe lo que cambió, para no pisar lo que anote otro celular
  const [saved] = useState(() => new Map(workers.map((w) => [w.id, workDays.find((d) => d.id === workDayId(w.id, date))])));
  const [rows, setRows] = useState<Record<string, Row>>(() => Object.fromEntries(workers.map((w) => {
    const day = saved.get(w.id);
    return [w.id, day
      ? { mark: day.status as Mark, amount: String(day.amount), extra: day.extra ? String(day.extra) : '', note: day.note }
      : { mark: null, amount: '', extra: '', note: '' }];
  })));
  const [reasons, setReasons] = useState<string[]>(() =>
    EXTRA_REASONS.filter((r) => [...saved.values()].some((d) => d?.extraReason.split(REASON_SEPARATOR).includes(r))));
  const [place, setPlace] = useState(() => {
    const latest = [...workDays].filter((d) => d.projectId && d.date <= date).sort((a, b) => b.date.localeCompare(a.date))[0];
    const today = [...saved.values()].find((d) => d?.projectId);
    const active = projects.filter((p) => p.status === 'active');
    return placeOf(today ?? latest, active.length === 1 ? active[0].id : '');
  });
  const [placeTouched, setPlaceTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [touched, setTouched] = useState(false);
  // Los valores casi nunca cambian: se muestran solo si se piden, para que la lista quepa
  const [showValues, setShowValues] = useState<string | null>(null);
  const single = workers.length === 1 ? workers[0] : null;

  const setRow = (id: string, change: Partial<Row>) => {
    setTouched(true);
    setRows((all) => ({ ...all, [id]: { ...all[id], ...change } }));
  };

  const marked = (worker: Worker, row: Row, mark: Mark | null): Row => {
    if (mark === null) return { mark, amount: '', extra: '', note: '' };
    if (mark === 'absent') return { mark, amount: '0', extra: '', note: row.note };
    const rate = rateOn(worker.rates, date);
    const wasWorking = row.mark === 'full' || row.mark === 'half';
    const extra = wasWorking ? row.extra : worker.allowsExtras && reasons.length > 0 ? String(reasons.length * EXTRA_AMOUNT) : '';
    return { mark, amount: String(mark === 'full' ? rate : rate / 2), extra, note: wasWorking ? row.note : '' };
  };

  const markAll = () => {
    setTouched(true);
    setRows((all) => Object.fromEntries(workers.map((w) =>
      [w.id, all[w.id].mark === null ? marked(w, all[w.id], 'full') : all[w.id]])));
  };

  const toggleReason = (reason: string) => {
    const adding = !reasons.includes(reason);
    setTouched(true);
    setReasons(EXTRA_REASONS.filter((r) => (r === reason ? adding : reasons.includes(r))));
    setRows((all) => Object.fromEntries(workers.map((w) => {
      const row = all[w.id];
      if (!w.allowsExtras || (row.mark !== 'full' && row.mark !== 'half')) return [w.id, row];
      const extra = Math.max(0, toNumber(row.extra) + (adding ? EXTRA_AMOUNT : -EXTRA_AMOUNT));
      return [w.id, { ...row, extra: extra ? String(extra) : '' }];
    })));
  };

  const draftOf = (worker: Worker): WorkDayDraft | null => {
    const row = rows[worker.id];
    if (!row.mark) return null;
    const before = saved.get(worker.id);
    const extra = row.mark === 'absent' ? 0 : toNumber(row.extra);
    return {
      status: row.mark,
      amount: row.mark === 'absent' ? 0 : toNumber(row.amount),
      extra,
      extraReason: extra > 0 ? reasons.join(REASON_SEPARATOR) : '',
      note: row.note.trim(),
      ...storedPlace(before?.projectId && !placeTouched ? placeOf(before, '') : place),
    };
  };

  const handleSave = async () => {
    if (!user || saving) return;
    setError('');
    const entries = workers
      .map((worker) => ({ worker, before: saved.get(worker.id), after: draftOf(worker) }))
      .filter(({ before, after }) => {
        if (!before || !after) return !!before !== !!after;
        return (Object.keys(after) as (keyof WorkDayDraft)[]).some((k) => (after[k] ?? null) !== (before[k] ?? null));
      });
    if (entries.length === 0) return onClose();
    if (entries.some(({ after }) => after && after.status !== 'absent' && after.amount <= 0)) {
      return setError('Falta el valor del día de alguien que vino');
    }
    if (entries.some(({ after }) => after && after.status !== 'absent' && !after.projectId)) return setError('Elige el proyecto');
    setSaving(true);
    try {
      await saveAttendance(date, entries, user);
      toast('Día guardado');
      onClose();
    } catch (err) {
      console.error('Error al guardar el día:', err);
      setError('Error al guardar. Intenta nuevamente.');
      setSaving(false);
    }
  };

  const extras = workers.some((w) => w.allowsExtras) && (
    <div>
      <p className="text-xs font-semibold text-gray-600 mb-2">¿Hubo trabajo extra? Suma {formatCurrency(EXTRA_AMOUNT)} {single ? '' : ' a quienes reciben extras'}</p>
      <div className="flex flex-wrap gap-2">
        {EXTRA_REASONS.map((r) => (
          <button key={r} type="button" aria-pressed={reasons.includes(r)} onClick={() => toggleReason(r)} className={chipClass(reasons.includes(r))}>{r}</button>
        ))}
      </div>
    </div>
  );
  const singleWorking = single && (rows[single.id].mark === 'full' || rows[single.id].mark === 'half');

  return (
    <Sheet
      title={single ? single.name : '¿Quién vino?'}
      subtitle={format(dayToDate(date), "EEEE d 'de' MMMM", { locale: es })}
      dirty={touched && !saving}
      onClose={onClose}
    >
      <div className="p-5 space-y-5">
        {!single && workers.some((w) => rows[w.id].mark === null) && (
          <button type="button" onClick={markAll} className="w-full min-h-11 py-2.5 bg-emerald-50 text-emerald-700 rounded-xl text-sm font-bold flex items-center justify-center gap-2">
            <Users className="w-4 h-4" /> {workers.every((w) => rows[w.id].mark === null) ? 'Vinieron todos' : 'Los demás vinieron'}
          </button>
        )}

        {!single && extras}

        <div className="space-y-3">
          {workers.map((w) => {
            const row = rows[w.id];
            const working = row.mark === 'full' || row.mark === 'half';
            return (
              <div key={w.id} className={cn(!single && 'border border-gray-200 rounded-2xl p-3')}>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="font-bold text-gray-900 truncate">{single ? '¿Vino a trabajar?' : w.name}</span>
                  <span className={cn('text-sm font-bold tabular-nums', working ? 'text-gray-900' : 'text-gray-400 font-medium')}>
                    {working ? formatCurrency(toNumber(row.amount) + toNumber(row.extra)) : row.mark === 'absent' ? 'No se paga' : 'Sin anotar'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {MARKS.map(({ id, label, active }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={row.mark === id}
                      aria-label={`${w.name}: ${label}`}
                      onClick={() => setRow(w.id, marked(w, row, row.mark === id ? null : id))}
                      className={cn('min-h-11 rounded-xl border text-sm font-semibold transition-colors', row.mark === id ? active : 'bg-white border-gray-200 text-gray-600')}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {working && !single && showValues !== w.id && (
                  <button type="button" onClick={() => setShowValues(w.id)} className="min-h-11 -mb-2 text-xs font-semibold text-gray-500 underline">Cambiar valor{w.allowsExtras && ' o extra'}</button>
                )}
                {working && (single || showValues === w.id) && (
                  <div className={cn('grid gap-2 mt-2', w.allowsExtras && 'grid-cols-2')}>
                    <label className="text-xs text-gray-500">
                      Valor del día
                      <AmountInput value={row.amount} onChange={(amount) => setRow(w.id, { amount })} aria-label={`Valor del día de ${w.name}`} className={cn(inputClass, 'px-3 py-2.5 mt-1')} />
                    </label>
                    {w.allowsExtras && (
                      <label className="text-xs text-gray-500">
                        Extra
                        <AmountInput value={row.extra} onChange={(extra) => setRow(w.id, { extra })} placeholder="0" aria-label={`Extra de ${w.name}`} className={cn(inputClass, 'px-3 py-2.5 mt-1')} />
                      </label>
                    )}
                  </div>
                )}
                {row.mark === 'absent' && (
                  <input value={row.note} onChange={(e) => setRow(w.id, { note: e.target.value })} placeholder="Motivo (opcional)" aria-label={`Motivo de ${w.name}`} className={cn(inputClass, 'px-3 py-2.5 mt-2')} />
                )}
              </div>
            );
          })}
        </div>

        {singleWorking && extras}

        <PlaceFields projects={projects} value={place} onChange={(p) => { setPlace(p); setPlaceTouched(true); setTouched(true); }} />
        <SheetFooter>
          <FormError message={error} />
          <button type="button" onClick={handleSave} disabled={saving} className={primaryButton}>
            {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />} Guardar{single ? '' : ' día'}
          </button>
        </SheetFooter>
      </div>
    </Sheet>
  );
}
