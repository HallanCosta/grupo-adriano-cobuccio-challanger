import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountPageFallback } from "@/components/templates/accountShell";
import { CarteiraContent } from "./carteiraContent";

export const metadata: Metadata = {
  title: {
    absolute: "Carteira | Grupo Adriano Cobuccio",
  },
};

export default function CarteiraPage() {
  return (
    <Suspense fallback={<AccountPageFallback />}>
      <CarteiraContent />
    </Suspense>
  );
}
