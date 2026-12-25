import { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';

// Va junto al botón de guardar: arriba del formulario queda fuera de la pantalla
// y parece que el botón no hizo nada
export default function FormError({ message }: { message: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [message]);

  if (!message) return null;
  return (
    <div ref={ref} role="alert" className="bg-red-50 text-red-600 text-sm p-4 rounded-xl flex items-start gap-3">
      <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
      <p>{message}</p>
    </div>
  );
}
