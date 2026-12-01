import { CircleAlert, CircleCheck } from "lucide-react";

type AccountEventToastProps = {
  message: string;
  tone?: "default" | "warning";
};

export const AccountEventToast = ({
  message,
  tone = "default",
}: AccountEventToastProps) => {
  const warning = tone === "warning";

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="account-event-toast"
      className={[
        "fixed right-4 bottom-6 z-50 flex max-w-sm items-start gap-3 rounded-2xl border px-4 py-3 text-sm shadow-[0_20px_50px_rgba(0,0,0,0.35)]",
        warning
          ? "border-brand-yellow/40 bg-navy-card text-brand-yellow"
          : "border-navy-card-border bg-navy-card text-white",
      ].join(" ")}
    >
      {warning ? (
        <CircleAlert
          aria-hidden="true"
          strokeWidth={1.7}
          className="mt-0.5 size-5 shrink-0 text-brand-yellow"
        />
      ) : (
        <CircleCheck
          aria-hidden="true"
          strokeWidth={1.7}
          className="mt-0.5 size-5 shrink-0 text-gold-light"
        />
      )}
      <p>{message}</p>
    </div>
  );
};
