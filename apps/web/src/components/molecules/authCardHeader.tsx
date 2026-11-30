import type { ReactNode } from "react";
import { User } from "lucide-react";

type AuthCardHeaderProps = {
  title: string;
  description: ReactNode;
};

export const AuthCardHeader = ({ title, description }: AuthCardHeaderProps) => (
  <div className="relative mb-6 flex items-center gap-3 pb-4 after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-linear-to-r after:from-gold after:to-gold/15">
    <div className="grid size-10 shrink-0 place-items-center rounded-full border-2 border-gold bg-white/[0.02]">
      <User
        aria-hidden="true"
        strokeWidth={1.7}
        className="size-5 stroke-white"
      />
    </div>
    <div>
      <h1 className="text-2xl leading-tight font-semibold">{title}</h1>
      <p className="mt-1 text-sm text-navy-muted">{description}</p>
    </div>
  </div>
);
