export interface OutboxEmailPayload {
  to: string;
  toName?: string | null;
  cc?: string[];
  identity?: string;
  template?: string;
  props?: Record<string, unknown>;
  subject?: string;
  html?: string;
  text?: string;
}

export type EmailSendResult =
  | { ok: true; providerMessageId: string }
  | { ok: false; error: string; retryable?: boolean };
