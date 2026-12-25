import { useRef, useState } from 'react';
import { ChevronRight, HardHat } from 'lucide-react';
import ActivitySelector from '../ActivitySelector';
import { useConstructionData } from '../../hooks/useConstructionData';
import { cn } from '../../lib/utils';
import { inputClass, labelClass } from './Sheet';
import type { Project } from '../../types';

export interface Place {
  projectId: string;
  stageId: string;
  stageName: string;
  activityId: string;
  activityName: string;
}

export const placeOf = (source: { [K in keyof Place]?: string | null } | undefined, fallbackProjectId: string): Place => ({
  projectId: source?.projectId || fallbackProjectId,
  stageId: source?.stageId || '',
  stageName: source?.stageName || '',
  activityId: source?.activityId || '',
  activityName: source?.activityName || '',
});

/** Sin actividad elegida no se guarda la etapa suelta, igual que en los gastos */
export const storedPlace = (p: Place) => ({
  projectId: p.projectId || null,
  stageId: p.activityId ? p.stageId : null,
  stageName: p.activityId ? p.stageName : null,
  activityId: p.activityId || null,
  activityName: p.activityId ? p.activityName : null,
});

interface PlaceFieldsProps {
  projects: Project[];
  value: Place;
  onChange: (place: Place) => void;
}

/** Proyecto y, si se quiere, actividad de obra */
export default function PlaceFields({ projects, value, onChange }: PlaceFieldsProps) {
  const { stages, activities } = useConstructionData();
  const [open, setOpen] = useState(false);
  // Al cambiar de etapa el selector avisa etapa y actividad seguidas: la segunda parte de la primera
  const latest = useRef(value);
  latest.current = value;
  const change = (part: Partial<Place>) => {
    latest.current = { ...latest.current, ...part };
    onChange(latest.current);
  };
  const options = projects.filter((p) => p.status === 'active' || p.id === value.projectId);

  return (
    <div className="space-y-3">
      <div>
        <label className={labelClass} htmlFor="worker-project">Proyecto</label>
        <select
          id="worker-project"
          value={value.projectId}
          onChange={(e) => onChange(placeOf(undefined, e.target.value))}
          className={inputClass}
        >
          <option value="">Elige el proyecto...</option>
          {options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      <div className="border border-orange-200 rounded-xl overflow-hidden">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full min-h-11 flex items-center justify-between gap-2 px-4 py-2.5 bg-orange-50 text-left">
          <span className="flex items-center gap-2 text-sm font-semibold text-orange-700 min-w-0">
            <HardHat className="w-4 h-4 flex-shrink-0" />
            <span className="truncate">{value.activityName ? `${value.stageName} › ${value.activityName}` : 'Actividad de obra (opcional)'}</span>
          </span>
          <ChevronRight className={cn('w-4 h-4 text-orange-400 flex-shrink-0 transition-transform', open && 'rotate-90')} />
        </button>
        {open && (
          <div className="p-4 border-t border-orange-100">
            <ActivitySelector
              stages={stages}
              activities={activities}
              selectedStageId={value.stageId}
              selectedActivityId={value.activityId}
              onStageChange={(stageId, stageName) => change({ stageId, stageName })}
              onActivityChange={(activityId, activityName) => change({ activityId, activityName })}
              projectId={value.projectId}
            />
          </div>
        )}
      </div>
    </div>
  );
}
