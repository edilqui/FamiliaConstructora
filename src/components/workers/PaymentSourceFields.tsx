import { useMemo } from 'react';
import { chipClass, inputClass, labelClass } from './Sheet';
import { lenderKey, summarizeLoans } from '../../lib/loans';
import { formatCurrency } from '../../lib/utils';
import type { PaymentSource } from '../../services/workerService';
import type { Transaction, User } from '../../types';

export interface SourceChoice {
  kind: PaymentSource['kind'];
  payerId: string;
  lender: string;
}

interface Lender {
  name: string;
  userId: string | null;
}

/** Quienes ya han prestado, y después el resto del grupo */
export function useLenders(transactions: Transaction[], users: User[]): Lender[] {
  return useMemo(() => {
    const known = summarizeLoans(transactions).lenders.map((l) => ({ name: l.name, userId: l.userId ?? null }));
    const rest = users.filter((u) => !known.some((l) => lenderKey(l.name) === lenderKey(u.name)));
    return [...known, ...rest.map((u) => ({ name: u.name, userId: u.id }))];
  }, [transactions, users]);
}

/** Lo elegido, listo para guardar; o el mensaje de lo que falta */
export function resolveSource(choice: SourceChoice, users: User[], lenders: Lender[]): PaymentSource | string {
  if (choice.kind === 'pocket') {
    const payer = users.find((u) => u.id === choice.payerId);
    return payer ? { kind: 'pocket', payer: { id: payer.id, name: payer.name } } : '¿Quién lo pagó de su bolsillo?';
  }
  if (choice.kind === 'loan') {
    const name = choice.lender.trim().replace(/\s+/g, ' ');
    if (!name) return '¿Quién prestó la plata?';
    const known = lenders.find((l) => lenderKey(l.name) === lenderKey(name));
    return { kind: 'loan', lenderName: known?.name ?? name, lenderUserId: known?.userId ?? null };
  }
  return { kind: 'box' };
}

interface PaymentSourceFieldsProps {
  value: SourceChoice;
  onChange: (value: SourceChoice) => void;
  amount: number;
  totalInBox: number;
  users: User[];
  lenders: Lender[];
}

export default function PaymentSourceFields({ value, onChange, amount, totalInBox, users, lenders }: PaymentSourceFieldsProps) {
  const isLender = (name: string) => lenderKey(value.lender) === lenderKey(name);
  return (
    <div>
      <p className={labelClass}>¿De dónde sale la plata?</p>
      <div className="flex flex-wrap gap-2">
        {([['box', 'Caja común'], ['pocket', 'Bolsillo de alguien'], ['loan', 'Un préstamo']] as const).map(([kind, label]) => (
          <button key={kind} type="button" aria-pressed={value.kind === kind} onClick={() => onChange({ ...value, kind })} className={chipClass(value.kind === kind)}>{label}</button>
        ))}
      </div>
      {value.kind === 'box' && (
        <p className={`text-xs mt-2 ml-1 ${amount > totalInBox ? 'text-red-600 font-medium' : 'text-gray-500'}`}>
          En la caja hay {formatCurrency(totalInBox)}.{amount > totalInBox && ` Faltan ${formatCurrency(amount - totalInBox)}.`}
        </p>
      )}
      {value.kind === 'pocket' && (
        <div className="mt-3">
          <p className="text-xs text-gray-600 mb-2">¿Quién lo pagó? Queda como aporte suyo.</p>
          <div className="flex flex-wrap gap-2">
            {users.map((u) => <button key={u.id} type="button" aria-pressed={value.payerId === u.id} onClick={() => onChange({ ...value, payerId: u.id })} className={chipClass(value.payerId === u.id)}>{u.name}</button>)}
          </div>
        </div>
      )}
      {value.kind === 'loan' && (
        <div className="mt-3">
          <p className="text-xs text-gray-600 mb-2">¿Quién la prestó? El grupo se la queda debiendo.</p>
          <div className="flex flex-wrap gap-2 mb-2">
            {lenders.slice(0, 8).map((l) => <button key={l.name} type="button" aria-pressed={isLender(l.name)} onClick={() => onChange({ ...value, lender: l.name })} className={chipClass(isLender(l.name))}>{l.name}</button>)}
          </div>
          <input value={value.lender} onChange={(e) => onChange({ ...value, lender: e.target.value })} placeholder="U otro nombre" aria-label="Quién prestó" className={inputClass} />
        </div>
      )}
    </div>
  );
}
