import { CircleCheck } from "lucide-react";

type AccountEventToastProps = {
  message: string;
};

export const AccountEventToast = ({ message }: AccountEventToastProps) => (
  <div
    role="status"
    aria-live="polite"
    data-testid="account-event-toast"
    className="fixed right-4 bottom-6 z-50 flex max-w-sm items-start gap-3 rounded-2xl border border-navy-card-border bg-navy-card px-4 py-3 text-sm text-white shadow-[0_20px_50px_rgba(0,0,0,0.35)]"
  >
    <CircleCheck
      aria-hidden="true"
      strokeWidth={1.7}
      className="mt-0.5 size-5 shrink-0 text-gold-light"
    />
    <p>{message}</p>
  </div>
);
