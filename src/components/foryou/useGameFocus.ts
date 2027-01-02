import { useRef } from "react";

/** For a dialog that's a game: keys go to it and not to its Close button, where Space would end it. Afterwards the focus is back where it was. */
export function useGameFocus() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: (e: Event) => {
      e.preventDefault();
      opener.current = document.activeElement as HTMLElement | null;
      (e.currentTarget as HTMLElement).focus();
    },
    onCloseAutoFocus: (e: Event) => {
      e.preventDefault();
      opener.current?.focus();
    },
  };
}
