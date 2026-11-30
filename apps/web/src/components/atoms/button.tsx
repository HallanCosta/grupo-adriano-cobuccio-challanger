import type { ComponentProps } from "react";

const baseClassName =
  "h-10 w-full cursor-pointer rounded-full text-sm font-semibold transition-[transform,filter,box-shadow] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:brightness-100";

const variantClassName = {
  gold: "bg-linear-to-b from-gold-light to-gold-dark text-gold-foreground shadow-[0_4px_12px_rgba(240,184,74,0.25)] hover:shadow-[0_6px_16px_rgba(240,184,74,0.35)] hover:brightness-[1.06] disabled:hover:shadow-[0_4px_12px_rgba(240,184,74,0.25)]",
  ghost:
    "border border-navy-card-border bg-transparent text-white hover:bg-white/5 disabled:hover:bg-transparent",
} as const;

export type ButtonProps = ComponentProps<"button"> & {
  pending?: boolean;
  loadingText?: string;
  variant?: keyof typeof variantClassName;
};

export const Button = ({
  children,
  className,
  type = "button",
  pending = false,
  loadingText,
  disabled,
  variant = "gold",
  ...props
}: ButtonProps) => (
  <button
    {...props}
    type={type}
    disabled={pending || disabled}
    aria-busy={pending || undefined}
    className={[baseClassName, variantClassName[variant], className]
      .filter(Boolean)
      .join(" ")}
  >
    {pending && loadingText ? loadingText : children}
  </button>
);
