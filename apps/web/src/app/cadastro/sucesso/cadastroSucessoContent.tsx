import { redirect } from "next/navigation";
import { AuthCardHeader } from "@/components/molecules/authCardHeader";
import { AuthShell } from "@/components/templates/authShell";
import { readRegisterSuccessFlash } from "@/app/cadastro/registerSuccessCookie";
import { RegisterSuccess } from "@/app/cadastro/registerSuccess";

/** Reads the registration flash cookie, so it must render behind a Suspense boundary. */
export const CadastroSucessoContent = async () => {
  const user = await readRegisterSuccessFlash();
  if (!user) {
    redirect("/cadastro");
  }

  return (
    <AuthShell>
      <AuthCardHeader
        title="Criar conta"
        description="Cadastre-se para abrir sua carteira."
      />
      <RegisterSuccess name={user.name} email={user.email} />
    </AuthShell>
  );
};
