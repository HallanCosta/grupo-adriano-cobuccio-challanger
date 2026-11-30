import type { ReactNode } from "react";

type QuickActionButtonProps = {
  label: string;
  icon: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
};

export const QuickActionButton = ({
  label,
  icon,
  onClick,
  disabled = false,
}: QuickActionButtonProps) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    aria-disabled={disabled || undefined}
    className="flex cursor-pointer flex-col items-center gap-2 text-white disabled:cursor-not-allowed disabled:opacity-45"
  >
    <span className="grid size-12 place-items-center rounded-full bg-linear-to-b from-gold-light to-gold-dark text-gold-foreground shadow-[0_4px_12px_rgba(240,184,74,0.25)]">
      {icon}
    </span>
    <span className="text-sm font-medium">{label}</span>
  </button>
);
