"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AccountEventToast } from "@/components/molecules/accountEventToast";
import {
  accountEventToastMessage,
  type AccountEventToastContent,
  type AccountUpdatedPayload,
} from "@/lib/accountEventToastMessage";

const TOAST_MS = 6_000;

type ConnectionState = "connecting" | "connected" | "reconnecting";

const parseAccountUpdated = (raw: string): AccountUpdatedPayload | null => {
  try {
    const payload = JSON.parse(raw) as AccountUpdatedPayload;
    if (payload?.type !== "account.updated") {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
};

/**
 * Listens to the same-origin `/carteira/events` stream. EventSource
 * reconnects on its own when the connection drops; this component does not
 * add a retry loop. Leaving `/carteira` closes the source.
 */
export const AccountRealtimeListener = () => {
  const router = useRouter();
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("connecting");
  const [toast, setToast] = useState<AccountEventToastContent | null>(null);

  useEffect(() => {
    const source = new EventSource("/carteira/events");

    const handleOpen = () => {
      setConnectionState("connected");
    };

    const handleUpdated = (message: MessageEvent<string>) => {
      const payload = parseAccountUpdated(message.data);
      if (!payload) {
        return;
      }
      router.refresh();
      const nextToast = accountEventToastMessage(payload);
      if (nextToast) {
        setToast(nextToast);
      }
    };

    const handleError = () => {
      setConnectionState("reconnecting");
    };

    source.addEventListener("open", handleOpen);
    source.addEventListener("account.updated", handleUpdated);
    source.addEventListener("error", handleError);

    return () => {
      source.removeEventListener("open", handleOpen);
      source.removeEventListener("account.updated", handleUpdated);
      source.removeEventListener("error", handleError);
      source.close();
    };
  }, [router]);

  useEffect(() => {
    if (!toast) {
      return undefined;
    }
    const timeoutId = window.setTimeout(() => {
      setToast(null);
    }, TOAST_MS);
    return () => window.clearTimeout(timeoutId);
  }, [toast]);

  return (
    <>
      <div
        data-testid="account-realtime"
        data-state={connectionState}
        className="sr-only"
      >
        {connectionState === "connected"
          ? "Atualizações em tempo real ativas"
          : "Conectando atualizações em tempo real"}
      </div>
      {toast ? <AccountEventToast message={toast.message} tone={toast.tone} /> : null}
    </>
  );
};
