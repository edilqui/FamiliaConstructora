import { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useScrollAwareHeader } from '../../hooks/useScrollAwareHeader';
import { useSmartBack } from '../../hooks/useSmartBack';
import { cn } from '../../lib/utils';

export default function PageHeader({ title, subtitle, fallback, action }: { title: string; subtitle: string; fallback: string; action?: ReactNode }) {
  const goBack = useSmartBack(fallback);
  const { hidden, spacerHeight, headerRef } = useScrollAwareHeader();
  return (
    <>
      <header
        ref={headerRef}
        className={cn(
          'fixed top-0 left-0 right-0 z-30 bg-white/90 backdrop-blur-md border-b border-gray-100 px-4 lg:px-8 py-3 lg:py-4 shadow-sm',
          'transition-transform duration-300 ease-in-out',
          hidden ? '-translate-y-full' : 'translate-y-0',
        )}
      >
        <div className="flex items-center gap-3">
          <button onClick={goBack} aria-label="Volver" className="p-2.5 -ml-1 hover:bg-gray-100 rounded-full transition-colors text-gray-600">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg lg:text-2xl font-bold text-gray-900 truncate">{title}</h1>
            <p className="text-xs text-gray-500 truncate">{subtitle}</p>
          </div>
          {action}
        </div>
      </header>
      <div style={{ height: spacerHeight }} />
    </>
  );
}
