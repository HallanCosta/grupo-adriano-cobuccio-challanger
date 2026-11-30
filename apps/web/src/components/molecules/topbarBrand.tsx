import Image from "next/image";
import Link from "next/link";

/** Compact brand used in the signed-in top bar. Links back to /carteira. */
export const TopbarBrand = () => (
  <Link
    href="/carteira"
    className="flex items-center gap-2.5 text-white no-underline"
  >
    <Image
      src="/logo.svg"
      alt=""
      width={34}
      height={32}
      className="h-8 w-auto"
      unoptimized
    />
    <div className="h-8 w-px bg-gold/55" />
    <div className="leading-[1.05]">
      <span className="block text-[8px] font-medium tracking-[1.6px] text-gold">
        GRUPO
      </span>
      <strong className="block text-xs font-medium tracking-wide uppercase">
        Adriano Cobuccio
      </strong>
    </div>
  </Link>
);
