import Image from "next/image";
import Link from "next/link";

type TopbarBrandProps = {
  /** When set, the brand is a link. Omit it on signed-out pages so it does not point at /carteira. */
  href?: string;
};

const BrandMark = () => (
  <>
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
  </>
);

const brandClassName = "flex items-center gap-2.5 text-white no-underline";

export const TopbarBrand = ({ href }: TopbarBrandProps) => {
  if (href) {
    return (
      <Link href={href} className={brandClassName}>
        <BrandMark />
      </Link>
    );
  }

  return (
    <div className={brandClassName}>
      <BrandMark />
    </div>
  );
};
