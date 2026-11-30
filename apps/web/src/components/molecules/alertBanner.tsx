import type { ReactNode } from "react";
import { TriangleAlert } from "lucide-react";

type AlertBannerProps = {
  tone: "warn" | "info";
  children: ReactNode;
};

const toneClassName = {
  warn: "border-warn/35 bg-warn/10 text-warn",
  info: "border-info/35 bg-info/10 text-info",
} as const;

export const AlertBanner = ({ tone, children }: AlertBannerProps) => (
  <div
    role="status"
    className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${toneClassName[tone]}`}
  >
    <TriangleAlert
      aria-hidden="true"
      strokeWidth={1.7}
      className="mt-0.5 size-4 shrink-0 stroke-current"
    />
    <div>{children}</div>
  </div>
);
