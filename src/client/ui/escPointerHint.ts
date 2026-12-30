export function setEscPointerHint(visible: boolean): void {
  const el = document.getElementById('esc-pointer-hint');
  if (!el) return;
  if (visible) {
    try {
      if (document.pointerLockElement && typeof document.exitPointerLock === 'function') {
        document.exitPointerLock();
      }
    } catch {
      // ignore sandbox pointer-lock errors
    }
    el.classList.add('show');
  } else {
    el.classList.remove('show');
  }
}
