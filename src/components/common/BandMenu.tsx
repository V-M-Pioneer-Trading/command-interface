import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import "./BandMenu.css";

// The one menu that is open, if any: opening another closes it, so there are never two popovers, whether
// the opener is a keyboard, a pointer or a test's plain click (a pointer press outside would not cover those).
let openMenu: { id: symbol; hide: () => void } | null = null;

/**
 * The one disclosure (the band menus, the Fleet system drop-down): a native trigger button and a popover under it,
 * right-aligned. Not an ARIA menu:
 * no `role="menu"`, no `aria-haspopup`, the body is ordinary content. The body is mounted only while open, so
 * what it reads (queries) costs nothing while the menu is closed.
 *
 * Closes on Escape (focus goes back to the trigger) and on a press outside (focus stays where the press put it).
 * `children` gets `close`, which also returns focus to the trigger. The caller styles the trigger
 * (`triggerClassName`) and may set `--band-menu-accent` on `className` to colour the popover's bracket.
 */
export function BandMenu({
  trigger,
  triggerClassName,
  className,
  title,
  ariaLabel,
  children,
}: {
  trigger: ReactNode;
  triggerClassName?: string;
  className?: string;
  title?: string;
  /** For a trigger whose text alone (initials) is not a name. */
  ariaLabel?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [menuId] = useState(() => Symbol("band-menu"));
  const bodyId = useId();
  const triggerId = useId();

  const hide = useCallback(() => {
    setOpen(false);
    if (openMenu?.id === menuId) openMenu = null;
  }, [menuId]);
  // By id, not a ref: `close` is handed to the body, which renders it.
  const close = useCallback(() => {
    hide();
    document.getElementById(triggerId)?.focus();
  }, [hide, triggerId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close();
    };
    const onPress = (e: Event) => {
      if (e.target instanceof Node && !rootRef.current?.contains(e.target)) hide();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPress, true);
    document.addEventListener("mousedown", onPress, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPress, true);
      document.removeEventListener("mousedown", onPress, true);
    };
  }, [open, close, hide]);

  // Unmounting frees the handle, so a later opener never calls a dead menu's setState.
  useEffect(() => hide, [hide]);

  const toggle = () => {
    if (open) {
      hide();
      return;
    }
    if (openMenu && openMenu.id !== menuId) openMenu.hide();
    openMenu = { id: menuId, hide };
    setOpen(true);
  };

  return (
    <div ref={rootRef} className={`lcars-band-menu${className ? ` ${className}` : ""}`}>
      <button
        id={triggerId}
        type="button"
        className={triggerClassName}
        title={title}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={open ? bodyId : undefined}
        onClick={toggle}
      >
        {trigger}
      </button>
      {open && (
        <div id={bodyId} className="lcars-band-menu__popover">
          {children(close)}
        </div>
      )}
    </div>
  );
}
