import { createPortal } from "react-dom";

/**
 * A bottom sheet (phone) or centred panel (PC) over everything, the phone's
 * navigation included. It goes to the terminal's root element, outside which
 * the scoped styles don't reach.
 */
export function Sheet({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 md:items-center" onClick={onClose}>
      {children}
    </div>,
    document.querySelector(".opencharts") ?? document.body,
  );
}
