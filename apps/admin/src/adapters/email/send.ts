import {
  dispatchEmailsThroughRelay,
  type SmtpRelayConfig,
} from "@/lib/email-transport";
import type { EmailSendResult, OutboxEmailPayload } from "./types";

export type { EmailSendResult, OutboxEmailPayload };

/**
 * Adapter facade matching @buildx/email dispatch surface while preserving
 * demo-admin's configured Nodemailer/Supabase SMTP pipeline.
 */
export async function dispatchEmailAdapter(
  payload: OutboxEmailPayload,
  config: SmtpRelayConfig,
): Promise<EmailSendResult> {
  const result = await dispatchEmailsThroughRelay(
    [
      {
        name: payload.toName ?? payload.to,
        email: payload.to,
        role: "Custom",
        formattedEmail: payload.text ?? payload.html ?? "",
      },
    ],
    payload.subject ?? "BuildX Notification",
    config,
  );

  if (result.deliveryMode === "smtp" || result.deliveredCount > 0) {
    return {
      ok: true,
      providerMessageId: `${result.deliveryMode}-${Date.now()}`,
    };
  }
  return {
    ok: false,
    error: result.note || "Email transport did not deliver message.",
    retryable: true,
  };
}
