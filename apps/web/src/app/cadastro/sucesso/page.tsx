import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCardHeader } from "@/components/molecules/authCardHeader";
import { AuthShell } from "@/components/templates/authShell";
import { CadastroSucessoContent } from "./cadastroSucessoContent";

export const metadata: Metadata = {
  title: {
    absolute: "Conta criada | Grupo Adriano Cobuccio",
  },
};

const CadastroSucessoFallback = () => (
  <AuthShell>
    <AuthCardHeader
      title="Criar conta"
      description="Cadastre-se para abrir sua carteira."
    />
    <p className="text-sm text-navy-muted">Carregando…</p>
  </AuthShell>
);

export default function CadastroSucessoPage() {
  return (
    <Suspense fallback={<CadastroSucessoFallback />}>
      <CadastroSucessoContent />
    </Suspense>
  );
}
