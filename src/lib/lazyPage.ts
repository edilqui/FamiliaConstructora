import { lazy, type ComponentType } from 'react';

const RELOAD_KEY = 'pageReloadedAt';
const RELOAD_GAP_MS = 30_000;

/**
 * Pantalla que se descarga solo al abrirla. Si la app se actualizó mientras estaba
 * abierta, el archivo viejo ya no existe: se recarga una vez para tomar la versión nueva.
 */
export function lazyPage(load: () => Promise<{ default: ComponentType }>) {
  return lazy(async () => {
    try {
      return await load();
    } catch (error) {
      let last = Date.now(); // Sin almacenamiento no se recarga: podría repetirse sin fin
      try {
        last = Number(sessionStorage.getItem(RELOAD_KEY));
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      } catch { /* se muestra el error */ }
      if (!navigator.onLine || Date.now() - last < RELOAD_GAP_MS) throw error;
      window.location.reload();
      return new Promise<never>(() => {});
    }
  });
}
