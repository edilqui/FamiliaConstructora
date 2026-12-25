import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { differenceInCalendarDays } from 'date-fns';
import { HardDrive } from 'lucide-react';
import { subscribeLastBackup } from '../services/backupLogService';

const REMIND_AFTER_DAYS = 30;
const SNOOZE_DAYS = 7;
const SNOOZE_KEY = 'backupReminderSnoozedAt'; // Posponer es de cada celular; la fecha de la copia es de todos

function isSnoozed(): boolean {
  try {
    const at = Number(localStorage.getItem(SNOOZE_KEY));
    return at > 0 && Date.now() - at < SNOOZE_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

export default function BackupReminder() {
  const navigate = useNavigate();
  const [lastBackup, setLastBackup] = useState<Date | null | undefined>(undefined); // undefined: cargando
  const [snoozed, setSnoozed] = useState(isSnoozed);

  useEffect(() => subscribeLastBackup(setLastBackup), []);

  if (snoozed || lastBackup === undefined) return null;
  const days = lastBackup ? differenceInCalendarDays(new Date(), lastBackup) : null;
  if (days !== null && days < REMIND_AFTER_DAYS) return null;

  const snooze = () => {
    try { localStorage.setItem(SNOOZE_KEY, String(Date.now())); } catch { /* sin almacenamiento: vuelve a salir */ }
    setSnoozed(true);
  };

  return (
    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
      <div className="flex items-start gap-3">
        <HardDrive className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-sm font-bold text-amber-900">
            {days === null ? 'Aún no hay una copia de seguridad registrada' : `Hace ${days} días no se hace una copia de seguridad`}
          </p>
          <p className="text-xs text-amber-800 mt-0.5">Guarda una para no perder las cuentas. Basta con que la haga uno.</p>
        </div>
      </div>
      <div className="flex gap-2 mt-3">
        <button onClick={snooze} className="flex-1 min-h-11 bg-white border border-amber-300 text-amber-900 text-sm font-semibold rounded-xl">
          En una semana
        </button>
        <button onClick={() => navigate('/settings/backup')} className="flex-1 min-h-11 bg-amber-600 text-white text-sm font-bold rounded-xl">
          Hacer copia
        </button>
      </div>
    </div>
  );
}
