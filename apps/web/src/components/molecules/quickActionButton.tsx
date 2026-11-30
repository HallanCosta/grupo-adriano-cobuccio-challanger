import Link from "next/link";
import type { ReactNode } from "react";

type QuickActionButtonProps = {
  label: string;
  icon: ReactNode;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
};

const className =
  "flex cursor-pointer flex-col items-center gap-2 text-white disabled:cursor-not-allowed disabled:opacity-45";

export const QuickActionButton = ({
  label,
  icon,
  onClick,
  href,
  disabled = false,
}: QuickActionButtonProps) => {
  const content = (
    <>
      <span className="grid size-12 place-items-center rounded-full bg-linear-to-b from-gold-light to-gold-dark text-gold-foreground shadow-[0_4px_12px_rgba(240,184,74,0.25)]">
        {icon}
      </span>
      <span className="text-sm font-medium">{label}</span>
    </>
  );

  if (href && !disabled) {
    return (
      <Link href={href} className={className}>
        {content}
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-disabled={disabled || undefined}
      className={className}
    >
      {content}
    </button>
  );
};
