import { useEffect, useRef, type KeyboardEvent } from "react";

const FOCUSABLE =
  'button:not([disabled]), summary, [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// WebKit can skip buttons on Tab. Keep the DOM order within an open menu
// or dialog, leaving the ends of a non-modal menu to normal page navigation.
export function moveTabFocus(event: KeyboardEvent<HTMLElement>, wrap = false) {
  if (event.key !== "Tab" || event.defaultPrevented) return;
  const controls = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE),
  ].filter(
    (el) =>
      !el.matches('[tabindex="-1"], :disabled') &&
      !el.closest("[inert], [hidden]") &&
      el.getClientRects().length,
  );
  const index = controls.findIndex((el) => el === document.activeElement);
  const next =
    controls[index + (event.shiftKey ? -1 : 1)] ??
    (wrap ? controls.at(event.shiftKey ? -1 : 0) : undefined);
  if (next || wrap) event.preventDefault();
  next?.focus();
}

export function useDialogFocus(
  onClose: (() => void) | null,
  initialFocusSelector?: string,
) {
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const initial = initialFocusSelector
      ? dialogRef.current?.querySelector<HTMLElement>(initialFocusSelector)
      : null;
    (
      initial ?? dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE)
    )?.focus();
  }, [initialFocusSelector]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" && onClose) {
      event.preventDefault();
      onClose();
      return;
    }
    moveTabFocus(event, true);
  };

  return { dialogRef, onKeyDown };
}
