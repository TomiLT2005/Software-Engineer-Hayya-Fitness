const TERMINAL_KEY = 'hayya_terminal_activa';
const BOOT_KEY = 'hayya_admin_booted';
const CHANNEL_NAME = 'hayya_terminal_channel';

function postChannelMessage(payload) {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const bc = new BroadcastChannel(CHANNEL_NAME);
    bc.postMessage(payload);
    bc.close();
  } catch {
    // Ignorar si el navegador restringe BroadcastChannel
  }
}

/** Lee si la terminal se encuentra activa actualmente. */
export function getTerminalActive() {
  if (typeof window === 'undefined') return false;
  return localStorage.getItem(TERMINAL_KEY) === 'true';
}

/** Cambia el estado de la terminal y notifica a todas las pestañas. */
export function setTerminalActive(active, { closeWindow = false } = {}) {
  if (typeof window === 'undefined') return;
  const next = Boolean(active);
  localStorage.setItem(TERMINAL_KEY, String(next));
  window.dispatchEvent(new Event('hayya:terminal-change'));
  postChannelMessage({ type: 'TERMINAL_STATE', active: next, closeWindow });
}

/**
 * Fuerza la terminal a iniciar APAGADA al comenzar una nueva sesión del sistema
 * (apertura inicial del panel, login o logout).
 */
export function resetTerminalOnSystemStart({ clearBoot = false } = {}) {
  if (typeof window === 'undefined') return;
  if (clearBoot) {
    sessionStorage.removeItem(BOOT_KEY);
  } else {
    sessionStorage.setItem(BOOT_KEY, '1');
  }
  setTerminalActive(false, { closeWindow: true });
}

/**
 * Se ejecuta una única vez por sesión de navegador al montar el panel administrativo:
 * garantiza que al iniciar el sistema la terminal arranque siempre apagada.
 */
export function ensureTerminalStartsOff() {
  if (typeof window === 'undefined') return;
  if (!sessionStorage.getItem(BOOT_KEY)) {
    sessionStorage.setItem(BOOT_KEY, '1');
    setTerminalActive(false, { closeWindow: true });
  }
}

/** Suscribe cambios de estado de la terminal entre componentes y pestañas. */
export function subscribeTerminalState(onChange) {
  if (typeof window === 'undefined') return () => {};

  const syncFromStorage = () => {
    onChange({ active: getTerminalActive(), closeWindow: false });
  };

  const onStorage = (e) => {
    if (!e.key || e.key === TERMINAL_KEY) syncFromStorage();
  };

  window.addEventListener('storage', onStorage);
  window.addEventListener('hayya:terminal-change', syncFromStorage);

  let bc = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(CHANNEL_NAME);
      bc.onmessage = (ev) => {
        if (ev?.data?.type === 'TERMINAL_STATE') {
          onChange({
            active: Boolean(ev.data.active),
            closeWindow: Boolean(ev.data.closeWindow),
          });
        }
      };
    } catch {
      bc = null;
    }
  }

  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('hayya:terminal-change', syncFromStorage);
    bc?.close();
  };
}
