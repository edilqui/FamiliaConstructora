import { useMemo, useState } from 'react';
import { addDays, addMonths, endOfMonth, format, startOfMonth, startOfWeek } from 'date-fns';
import { es } from 'date-fns/locale';
import { Check, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import FormError from '../FormError';
import DayMark, { DayLegend } from './DayMark';
import PlaceFields, { placeOf, storedPlace } from './PlaceFields';
import { chipClass, primaryButton } from './Sheet';
import { cn } from '../../lib/utils';
import { dayKey, dayToDate, EXTRA_REASONS, paintDay, unmarkedDays, workDayId, type Mark, type WorkerSummary } from '../../lib/workers';
import { saveWorkerDays, type WorkDayDraft } from '../../services/workerService';
import { useAuthStore } from '../../store/useAuthStore';
import { toast } from '../../store/useToastStore';
import type { Project, WorkDay } from '../../types';

interface WorkerCalendarProps {
  summary: WorkerSummary;
  workDays: WorkDay[];
  projects: Project[];
  canEdit: boolean;
  startPainting: boolean;
  onOpenDay: (date: string) => void;
}

type Brush = Mark | 'clear';
const BRUSHES: { id: Brush; label: string }[] = [
  { id: 'full', label: 'Vino' }, { id: 'half', label: 'Medio día' }, { id: 'absent', label: 'No vino' }, { id: 'clear', label: 'Borrar' },
];

export default function WorkerCalendar({ summary, workDays, projects, canEdit, startPainting, onOpenDay }: WorkerCalendarProps) {
  const { worker, owedDays } = summary;
  const user = useAuthStore((state) => state.user);
  const today = dayKey(new Date());
  const missing = useMemo(() => unmarkedDays(worker, workDays), [worker, workDays]);
  const [month, setMonth] = useState(() => startOfMonth(startPainting && missing.length ? dayToDate(missing[0]) : new Date()));
  const [painting, setPainting] = useState(startPainting);
  const [brush, setBrush] = useState<Brush>('full');
  const [reasons, setReasons] = useState<string[]>([]);
  const [draft, setDraft] = useState<Record<string, ReturnType<typeof paintDay>>>({}); // null: queda sin anotar
  const [place, setPlace] = useState(() => {
    const latest = [...workDays].filter((d) => d.projectId).sort((a, b) =>
      Number(b.workerId === worker.id) - Number(a.workerId === worker.id) || b.date.localeCompare(a.date))[0];
    return placeOf(latest, '');
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const byDate = useMemo(
    () => new Map(workDays.filter((d) => d.workerId === worker.id && d.status !== 'undated').map((d) => [d.date, d])),
    [workDays, worker.id],
  );
  const owed = new Set(owedDays.map((d) => d.id));
  const dates: string[] = [];
  for (let d = startOfWeek(month, { weekStartsOn: 1 }); d <= endOfMonth(month) || dates.length % 7 !== 0; d = addDays(d, 1)) dates.push(dayKey(d));
  const count = Object.keys(draft).length;

  const paint = (date: string) => {
    const before = byDate.get(date);
    const next = { ...draft };
    // Tocar de nuevo un día recién marcado lo deja como estaba
    if (date in next) delete next[date];
    else if (brush === 'clear') { if (before) next[date] = null; }
    else {
      const painted = paintDay(worker, date, brush, reasons, before);
      if (painted) next[date] = painted;
    }
    setDraft(next);
  };

  const stop = () => { setPainting(false); setDraft({}); setError(''); };

  const save = async () => {
    if (!user || saving) return;
    setError('');
    if (Object.values(draft).some((d) => d && d.status !== 'absent') && !place.projectId) return setError('Elige el proyecto');
    setSaving(true);
    try {
      await saveWorkerDays(worker, Object.entries(draft).map(([date, d]) => {
        const before = byDate.get(date);
        const after: WorkDayDraft | null = d && { ...d, ...storedPlace(before?.projectId ? placeOf(before, '') : place) };
        return { date, before, after };
      }), user);
      toast(count === 1 ? 'Día guardado' : `${count} días guardados`);
      stop();
    } catch (err) {
      console.error('Error al guardar los días:', err);
      setError('Error al guardar. Intenta nuevamente.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <button onClick={() => setMonth(addMonths(month, -1))} aria-label="Mes anterior" className="p-3 -ml-2 text-gray-600"><ChevronLeft className="w-5 h-5" /></button>
        <h2 className="font-bold text-gray-900 first-letter:uppercase">{format(month, 'MMMM yyyy', { locale: es })}</h2>
        <button onClick={() => setMonth(addMonths(month, 1))} disabled={dayKey(addMonths(month, 1)) > today} aria-label="Mes siguiente" className="p-3 -mr-2 text-gray-600 disabled:opacity-30"><ChevronRight className="w-5 h-5" /></button>
      </div>

      {painting && (
        <div className="bg-orange-50 rounded-xl p-3 space-y-2">
          <p className="text-sm font-semibold text-orange-900">Elige qué pasó y luego toca los días</p>
          <div className="flex flex-wrap gap-2">
            {BRUSHES.map(({ id, label }) => <button key={id} type="button" aria-pressed={brush === id} onClick={() => setBrush(id)} className={chipClass(brush === id)}>{label}</button>)}
          </div>
          {worker.allowsExtras && (brush === 'full' || brush === 'half') && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-orange-900">Con extra de:</span>
              {EXTRA_REASONS.map((r) => (
                <button key={r} type="button" aria-pressed={reasons.includes(r)} onClick={() => setReasons(EXTRA_REASONS.filter((x) => (x === r ? !reasons.includes(r) : reasons.includes(x))))} className={chipClass(reasons.includes(r))}>{r}</button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-7 gap-y-1">
        {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((l, i) => <span key={i} className="text-center text-xs font-semibold text-gray-500">{l}</span>)}
        {dates.map((date) => {
          if (date.slice(0, 7) !== format(month, 'yyyy-MM')) return <span key={date} />;
          const saved = byDate.get(date);
          const changed = date in draft;
          const day = changed ? draft[date] ?? undefined : saved;
          const status = !day ? (missing.includes(date) ? 'falta anotar' : 'sin anotar') : { full: 'vino', half: 'medio día', absent: 'no vino', undated: '' }[day.status];
          return (
            <button
              key={date}
              type="button"
              disabled={!canEdit || date > today || (!painting && !worker.active && !saved)}
              onClick={() => (painting ? paint(date) : onOpenDay(date))}
              aria-label={`${format(dayToDate(date), "EEEE d 'de' MMMM", { locale: es })}: ${status}`}
              className="flex flex-col items-center py-1 disabled:opacity-50"
            >
              <span className={cn('text-[11px]', date === today ? 'font-bold text-orange-600' : 'text-gray-500')}>{Number(date.slice(8))}</span>
              <DayMark day={day} owed={changed || (!!saved && owed.has(saved.id))} missing={missing.includes(date)} className={cn(changed && 'ring-2 ring-orange-600 ring-offset-1')} />
            </button>
          );
        })}
      </div>

      {painting ? (
        <>
          <PlaceFields projects={projects} value={place} onChange={setPlace} />
          <FormError message={error} />
          <div className="flex gap-2">
            <button type="button" onClick={stop} disabled={saving} className="min-h-[52px] px-5 bg-gray-100 text-gray-700 rounded-xl font-semibold">Cancelar</button>
            <button type="button" onClick={save} disabled={saving || count === 0} className={primaryButton}>
              {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />}
              {count === 0 ? 'Toca los días' : `Guardar ${count} ${count === 1 ? 'día' : 'días'}`}
            </button>
          </div>
        </>
      ) : (
        <>
          {canEdit && worker.active && (
            <button type="button" onClick={() => setPainting(true)} className="w-full min-h-11 bg-orange-50 text-orange-700 rounded-xl text-sm font-bold">Marcar varios días</button>
          )}
          <DayLegend />
        </>
      )}
    </section>
  );
}
