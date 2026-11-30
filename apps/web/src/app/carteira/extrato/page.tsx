import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountPageFallback } from "@/components/templates/accountShell";
import { ExtratoContent } from "./extratoContent";

export const metadata: Metadata = {
  title: {
    absolute: "Extrato | Grupo Adriano Cobuccio",
  },
};

export default function ExtratoPage() {
  return (
    <Suspense fallback={<AccountPageFallback />}>
      <ExtratoContent />
    </Suspense>
  );
}
