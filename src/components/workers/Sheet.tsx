import { ReactNode, useState } from 'react';
import { X } from 'lucide-react';
import ConfirmDialog from '../ConfirmDialog';
import { runAfterModalClosed, useModalHistory } from '../../hooks/useModalHistory';

interface SheetProps {
  title: string;
  subtitle?: string;
  dirty?: boolean; // Hay cambios sin guardar: se pregunta antes de cerrar
  onClose: () => void;
  children: ReactNode;
}

export default function Sheet({ title, subtitle, dirty = false, onClose, children }: SheetProps) {
  const [asking, setAsking] = useState(false);
  // El atrás del sistema gasta la entrada de historial de la hoja; si se queda abierta, hay que reponerla
  const [inHistory, setInHistory] = useState(true);
  useModalHistory(inHistory, () => {
    if (!dirty) return onClose();
    setInHistory(false);
    setAsking(true);
  });
  const requestClose = () => (dirty ? setAsking(true) : onClose());
  const keepEditing = () => {
    setAsking(false);
    runAfterModalClosed(() => setInHistory(true));
  };

  // De a una: dos retrocesos juntos dejarían desfasado el atrás del sistema
  const leave = () => {
    setAsking(false);
    runAfterModalClosed(onClose);
  };

  return (
    <>
      <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4">
        <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-in fade-in" onClick={requestClose} />
        <div className="relative bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[95dvh] overflow-y-auto animate-in slide-in-from-bottom-10 sm:zoom-in-95 duration-300">
          <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-xl font-bold text-gray-900">{title}</h2>
              {subtitle && <p className="text-sm text-gray-500 first-letter:uppercase">{subtitle}</p>}
            </div>
            <button type="button" onClick={requestClose} aria-label="Cerrar" className="p-2.5 bg-gray-100 hover:bg-gray-200 rounded-full transition-colors">
              <X className="w-5 h-5 text-gray-600" />
            </button>
          </div>
          {children}
        </div>
      </div>
      <ConfirmDialog
        open={asking}
        title="¿Salir sin guardar?"
        message="Se perderá lo que marcaste o escribiste."
        confirmLabel="Salir"
        onConfirm={leave}
        onCancel={keepEditing}
      />
    </>
  );
}

/** Error y botón de guardar, siempre a la vista. Va de último dentro de un contenedor con p-5 */
export function SheetFooter({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 -mx-5 -mb-5 px-5 pt-3 pb-[calc(0.75rem_+_env(safe-area-inset-bottom))] bg-white/95 backdrop-blur-sm border-t border-gray-100 space-y-3">
      {children}
    </div>
  );
}

export const labelClass = 'block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 ml-1';
export const inputClass = 'w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm font-medium focus:ring-2 focus:ring-orange-500 focus:bg-white outline-none transition-all';
export const primaryButton = 'w-full min-h-[52px] py-3 bg-orange-600 text-white rounded-xl font-bold shadow-md active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2';
export const chipClass = (active: boolean) =>
  `min-h-11 px-3 py-1.5 rounded-full border text-sm font-medium transition-colors ${active ? 'bg-orange-600 border-orange-600 text-white' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'}`;
