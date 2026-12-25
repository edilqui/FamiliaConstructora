import { describe, expect, it } from 'vitest';
import { tx } from '../test/builders';
import { withCurrentNames } from './currentNames';
import { timeForDate } from './dateInputs';
import { findSimilarExpense } from './duplicates';
import { isInRange, parseLocalDate, periodRange } from './financeFilters';

describe('fechas en hora de Colombia', () => {
  it('no corre el día', () => expect(parseLocalDate('2026-12-25')!.getDate()).toBe(25));
  it('el último día del rango cuenta completo', () => {
    const range = periodRange({ period: 'custom', projectId: '', from: '2026-01-01', to: '2026-01-31' });
    expect(isInRange(new Date(2026, 0, 31, 23, 30), range)).toBe(true);
    expect(isInRange(new Date(2026, 1, 1), range)).toBe(false);
  });
  it('ajusta la hora solo si la fecha es hoy y aún no llega', () => {
    const now = new Date(2026, 11, 25, 9, 30);
    expect(timeForDate('2026-12-25', '15:00', now)).toBe('09:30');
    expect(timeForDate('2026-12-24', '15:00', now)).toBe('15:00');
    expect(timeForDate('2026-12-25', '08:00', now)).toBe('08:00');
  });
});

describe('gasto repetido', () => {
  const saved = tx({ amount: 300, description: 'Jornal Luis', date: new Date(2026, 8, 25, 21) });
  const candidate = { amount: 300, description: ' jornal LUIS', projectId: 'p1', date: new Date(2026, 8, 26, 10) };
  it('lo encuentra a pocas horas', () => expect(findSimilarExpense(candidate, [saved])).toBe(saved));
  it('no confunde el jornal del día siguiente, otro monto ni otro proyecto', () => {
    expect(findSimilarExpense({ ...candidate, date: new Date(2026, 8, 26, 21) }, [saved])).toBeUndefined();
    expect(findSimilarExpense({ ...candidate, amount: 301 }, [saved])).toBeUndefined();
    expect(findSimilarExpense({ ...candidate, projectId: 'p2' }, [saved])).toBeUndefined();
  });
});

it('muestra el nombre actual y conserva la copia si el original ya no existe', () => {
  const [t] = withCurrentNames([tx({ categoryName: 'Vieja', stageId: 'x', stageName: 'Borrada' })], { projects: [], categories: [{ id: 'c1', name: 'Nueva' }], stages: [], activities: [] });
  expect(t).toMatchObject({ categoryName: 'Nueva', stageName: 'Borrada', project: 'Obra' });
});
