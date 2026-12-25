import { toast } from '../store/useToastStore';

// Con señal muy débil el celular dice que hay internet, pero el guardado no termina
const MAX_WAIT_MS = 10_000;
const NOTICE_GAP_MS = 5_000;

let weakSignal = false;
let lastNoticeAt = 0;

function notifyQueued() {
  if (Date.now() - lastNoticeAt < NOTICE_GAP_MS) return;
  lastNoticeAt = Date.now();
  toast('Sin internet: quedó guardado en este celular y se enviará solo. No lo registres otra vez.', { type: 'info', duration: 7000 });
}

/**
 * Firestore guarda primero en el celular, pero su promesa solo termina cuando el
 * servidor responde: sin internet, esperarla deja el formulario cargando para siempre.
 * Aquí se espera al servidor solo si hay conexión; si no, el cambio queda en cola.
 * Un rechazo que llega a tiempo se lanza como siempre; si llega después, se avisa.
 */
export function settleWrite(write: Promise<unknown>, maxWaitMs = MAX_WAIT_MS): Promise<void> {
  return new Promise((resolve, reject) => {
    let queued = false;
    const queue = () => {
      if (queued) return;
      queued = true;
      clearTimeout(timer);
      window.removeEventListener('offline', queue);
      notifyQueued();
      resolve();
    };
    const timer = setTimeout(() => { weakSignal = true; queue(); }, maxWaitMs);
    window.addEventListener('offline', queue);

    write.then(
      () => {
        weakSignal = false;
        clearTimeout(timer);
        window.removeEventListener('offline', queue);
        resolve();
      },
      (error) => {
        clearTimeout(timer);
        window.removeEventListener('offline', queue);
        if (queued) {
          console.error('Un cambio en cola fue rechazado:', error);
          toast('Un cambio que estaba pendiente no se pudo guardar. Revísalo y regístralo de nuevo.', { type: 'error', duration: 10000 });
        }
        reject(error);
      },
    );

    if (!navigator.onLine || weakSignal) queue();
  });
}
