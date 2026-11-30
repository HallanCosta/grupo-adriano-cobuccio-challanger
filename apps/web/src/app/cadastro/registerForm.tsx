"use client";

import Link from "next/link";
import { useActionState, useState, type ChangeEvent } from "react";
import { Button } from "@/components/atoms/button";
import { CircleAlert, Lock, Mail, User } from "lucide-react";
import { Input } from "@/components/molecules/input";
import { registerUser } from "./actions";
import { initialRegisterState } from "./registerState";
import { RegisterSuccess } from "./registerSuccess";

const SHORT_PASSWORD_MESSAGE = "A senha deve ter pelo menos 8 caracteres";

const iconClassName = "size-4 shrink-0 stroke-navy-input-text";

export const RegisterForm = () => {
  const [state, formAction, pending] = useActionState(
    registerUser,
    initialRegisterState,
  );
  const [passwordEdited, setPasswordEdited] = useState(false);
  const [passwordLength, setPasswordLength] = useState(0);

  if (state.status === "success") {
    return <RegisterSuccess name={state.user.name} email={state.user.email} />;
  }

  const fieldErrors = state.status === "error" ? state.fieldErrors : {};
  const values =
    state.status === "error" ? state.values : { name: "", email: "" };
  const clientPasswordError =
    passwordEdited && passwordLength < 8
      ? SHORT_PASSWORD_MESSAGE
      : undefined;
  const passwordError = fieldErrors.password ?? clientPasswordError;

  const handlePasswordChange = (event: ChangeEvent<HTMLInputElement>) => {
    setPasswordEdited(true);
    setPasswordLength(event.target.value.length);
  };

  return (
    <>
      <form action={formAction} noValidate className="space-y-4">
        {state.status === "error" ? (
          <p
            role="alert"
            className="flex items-center gap-1.5 text-xs text-danger"
          >
            <CircleAlert
              aria-hidden="true"
              strokeWidth={1.7}
              className="size-3.5 shrink-0 stroke-danger"
            />
            <span>{state.message}</span>
          </p>
        ) : null}

        <Input
          id="name"
          name="name"
          label="Nome"
          icon={
            <User
              aria-hidden="true"
              strokeWidth={1.7}
              className={iconClassName}
            />
          }
          autoComplete="name"
          placeholder="Seu nome"
          defaultValue={values.name}
          required
          maxLength={100}
          error={fieldErrors.name}
        />

        <Input
          id="email"
          name="email"
          label="E-mail"
          icon={
            <Mail
              aria-hidden="true"
              strokeWidth={1.7}
              className={iconClassName}
            />
          }
          type="email"
          autoComplete="email"
          placeholder="voce@email.com"
          defaultValue={values.email}
          required
          error={fieldErrors.email}
        />

        <Input
          id="password"
          name="password"
          label="Senha"
          icon={
            <Lock
              aria-hidden="true"
              strokeWidth={1.7}
              className={iconClassName}
            />
          }
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
          error={passwordError}
          onChange={handlePasswordChange}
        />

        <Button
          type="submit"
          pending={pending}
          loadingText="Criando conta…"
        >
          Criar conta
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-navy-muted">
        Já tem conta?{" "}
        <Link
          href="/login"
          className="font-semibold text-gold transition hover:text-gold-light"
        >
          Entrar
        </Link>
      </p>
    </>
  );
};
