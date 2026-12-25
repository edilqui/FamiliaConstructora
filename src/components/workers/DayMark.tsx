import { Check, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { WorkDay } from '../../types';

interface DayMarkProps {
  day?: Pick<WorkDay, 'status' | 'extra'>;
  owed: boolean;
  missing: boolean; // Ya pasó y no se anotó
  className?: string;
}

/** El mismo dibujo en la semana y en el calendario */
export default function DayMark({ day, owed, missing, className }: DayMarkProps) {
  return (
    <span className={cn(
      'relative w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold border',
      !day ? (missing ? 'border-dashed border-gray-400 text-gray-600' : 'border-gray-100 text-gray-300')
        : day.status === 'absent' ? 'bg-red-50 border-red-200 text-red-600'
        : owed ? 'bg-amber-100 border-amber-300 text-amber-800'
        : 'bg-emerald-100 border-emerald-200 text-emerald-700',
      className,
    )}>
      {!day ? (missing ? '?' : '·') : day.status === 'absent' ? <X className="w-4 h-4" /> : day.status === 'half' ? '½' : <Check className="w-4 h-4" />}
      {!!day && day.extra > 0 && (
        <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-orange-600 text-white text-[11px] leading-4 text-center">+</span>
      )}
    </span>
  );
}

export function DayLegend() {
  return (
    <p className="text-xs text-gray-600 px-1 leading-relaxed">
      <strong className="text-emerald-700">Verde</strong>: vino y está pagado. <strong className="text-amber-700">Amarillo</strong>: vino y se debe.{' '}
      <strong className="text-red-600">Rojo</strong>: no vino. <strong>?</strong>: falta anotar. <strong className="text-orange-600">+</strong>: tuvo extra.
    </p>
  );
}
