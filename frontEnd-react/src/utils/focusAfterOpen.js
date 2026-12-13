/**
 * Puts the cursor in a form's first field shortly after its dialog opens. Call it from the
 * effect that runs on open and return the result as the cleanup.
 *
 * It gives up when focus has moved since: on a slow device the person may already be in
 * another field, and taking focus back would send their typing to the wrong field, or make
 * Escape close the whole form instead of the calendar they had just opened.
 */
export function focusAfterOpen(fieldRef, delay = 50) {
  const focusedAtOpen = document.activeElement;
  const timer = setTimeout(() => {
    if (document.activeElement === focusedAtOpen) fieldRef.current?.focus();
  }, delay);
  return () => clearTimeout(timer);
}
