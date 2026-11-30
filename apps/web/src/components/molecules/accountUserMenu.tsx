"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { LogOut } from "lucide-react";

type AccountUserMenuProps = {
  firstName: string;
  logoutAction: () => Promise<void>;
};

const initialOf = (name: string): string =>
  (name.trim().charAt(0) || "?").toUpperCase();

export const AccountUserMenu = ({
  firstName,
  logoutAction,
}: AccountUserMenuProps) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRef = useRef<HTMLButtonElement>(null);
  const reactId = useId();
  const menuId = `${reactId}-menu`;

  const handleToggle = () => setOpen((current) => !current);

  const handleClose = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    handleClose();
  };

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    itemRef.current?.focus();
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  return (
    <div ref={rootRef} className="relative shrink-0" onKeyDown={handleKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        aria-label="Menu da conta"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={handleToggle}
        className="grid size-10 cursor-pointer place-items-center rounded-full bg-gold/20 text-sm font-semibold text-gold hover:bg-gold/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
      >
        <span aria-hidden="true">{initialOf(firstName)}</span>
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Menu da conta"
          className="absolute right-0 z-20 mt-2 w-40 rounded-xl border border-navy-card-border bg-navy-card p-1 shadow-[0_16px_40px_rgba(0,0,0,0.35)] backdrop-blur-[8px]"
        >
          <form action={logoutAction}>
            <button
              ref={itemRef}
              type="submit"
              role="menuitem"
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-danger transition-colors hover:bg-danger/10"
            >
              <LogOut
                aria-hidden="true"
                strokeWidth={1.7}
                className="size-4 shrink-0 stroke-current"
              />
              Sair
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
};
