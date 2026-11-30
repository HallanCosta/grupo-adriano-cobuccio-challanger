import Link from "next/link";
import { TopbarBrand } from "@/components/molecules/topbarBrand";

type AccountTopbarProps = {
  firstName: string;
  logoutAction: () => Promise<void>;
};

const initialOf = (name: string): string =>
  (name.trim().charAt(0) || "?").toUpperCase();

export const AccountTopbar = ({
  firstName,
  logoutAction,
}: AccountTopbarProps) => (
  <header className="relative z-10 border-b border-navy-card-border bg-[rgba(2,16,36,0.72)] backdrop-blur-md">
    <div className="mx-auto flex h-16 max-w-[960px] items-center justify-between gap-4 px-4">
      <TopbarBrand />
      <nav className="hidden items-center gap-5 sm:flex" aria-label="Principal">
        <Link
          href="/carteira"
          aria-current="page"
          className="border-b-2 border-gold pb-0.5 text-sm font-medium text-white"
        >
          Início
        </Link>
        <span
          aria-disabled="true"
          className="cursor-not-allowed text-sm text-navy-muted opacity-60"
        >
          Extrato
        </span>
      </nav>
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="grid size-8 place-items-center rounded-full bg-gold/20 text-sm font-semibold text-gold"
          >
            {initialOf(firstName)}
          </span>
          <span className="hidden text-sm text-white sm:inline">{firstName}</span>
        </div>
        <form action={logoutAction}>
          <button
            type="submit"
            className="cursor-pointer text-sm text-navy-muted transition-colors hover:text-white"
          >
            Sair
          </button>
        </form>
      </div>
    </div>
  </header>
);
