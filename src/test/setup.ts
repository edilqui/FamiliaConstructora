import { beforeEach, vi } from 'vitest';
import { ctl, store } from './fakeFirestore';

vi.mock('firebase/firestore', () => import('./fakeFirestore'));
vi.mock('firebase/app', () => ({ initializeApp: () => ({}) }));
vi.mock('firebase/auth', () => ({ getAuth: () => ({ currentUser: null }), GoogleAuthProvider: class {} }));

export const network = { online: true };
vi.stubGlobal('window', new EventTarget());
vi.stubGlobal('navigator', { get onLine() { return network.online; } });
vi.spyOn(console, 'log').mockImplementation(() => {});
vi.spyOn(console, 'error').mockImplementation(() => {});

beforeEach(() => {
  for (const key of Object.keys(store)) delete store[key];
  ctl.hang = false;
  ctl.fail = false;
  network.online = true;
});
