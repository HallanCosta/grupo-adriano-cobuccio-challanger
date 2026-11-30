import "server-only";
import { cookies } from "next/headers";

export const REGISTER_SUCCESS_COOKIE = "gac_register_success";

type RegisterSuccessFlash = {
  name: string;
  email: string;
};

const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.SESSION_COOKIE_SECURE === "true",
  path: "/",
  maxAge: 60 * 10,
};

export const saveRegisterSuccessFlash = async (
  user: RegisterSuccessFlash,
): Promise<void> => {
  const store = await cookies();
  store.set(REGISTER_SUCCESS_COOKIE, JSON.stringify(user), cookieOptions);
};

export const readRegisterSuccessFlash = async (): Promise<
  RegisterSuccessFlash | undefined
> => {
  const store = await cookies();
  const raw = store.get(REGISTER_SUCCESS_COOKIE)?.value;
  if (!raw) return undefined;

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof (parsed as RegisterSuccessFlash).name !== "string" ||
      typeof (parsed as RegisterSuccessFlash).email !== "string"
    ) {
      return undefined;
    }
    const user = parsed as RegisterSuccessFlash;
    if (user.name.length === 0 || user.email.length === 0) {
      return undefined;
    }
    return user;
  } catch {
    return undefined;
  }
};
