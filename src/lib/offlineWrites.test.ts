import { beforeEach, expect, it, vi } from 'vitest';
import { network } from '../test/setup';

const never = () => new Promise<void>(() => {});
let settleWrite: typeof import('./offlineWrites').settleWrite;
let messages: () => string[];

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  ({ settleWrite } = await import('./offlineWrites'));
  const { useToastStore } = await import('../store/useToastStore');
  messages = () => useToastStore.getState().toasts.map((t) => t.message);
  return () => { vi.useRealTimers(); };
});

it('sin internet no se queda esperando y avisa una sola vez', async () => {
  network.online = false;
  await settleWrite(never());
  await settleWrite(never());
  expect(messages().filter((m) => m.startsWith('Sin internet'))).toHaveLength(1);
});
it('con señal débil deja de esperar, y la siguiente vez no espera', async () => {
  const first = settleWrite(never(), 1000);
  await vi.advanceTimersByTimeAsync(1000);
  await first;
  await settleWrite(never(), 1000);
});
it('termina si el internet se cae a mitad de guardar', async () => {
  const pending = settleWrite(never());
  window.dispatchEvent(new Event('offline'));
  await pending;
});
it('un rechazo a tiempo se muestra como error', async () => {
  await expect(settleWrite(Promise.reject(new Error('no')))).rejects.toThrow('no');
});
it('un rechazo tardío avisa', async () => {
  let reject!: (e: Error) => void;
  const pending = settleWrite(new Promise((_, r) => { reject = r; }), 10);
  await vi.advanceTimersByTimeAsync(10);
  await pending;
  reject(new Error('tarde'));
  await vi.advanceTimersByTimeAsync(0);
  expect(messages().some((m) => m.includes('no se pudo guardar'))).toBe(true);
});
