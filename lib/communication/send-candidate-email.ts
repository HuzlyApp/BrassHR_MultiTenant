import { Resend } from "resend";
import { emailDeliveryValidationMessage } from "@/lib/email/email-domain";
import { requireResendConfig } from "@/lib/communication/env";
import {
  plainTextToHtml,
  sanitizeEmailBody,
  sanitizeEmailSubject,
} from "@/lib/communication/sanitize";

export type SendCandidateEmailInput = {
  to: string;
  subject: string;
  body: string;
  bodyHtml?: string | null;
};

export type SendCandidateEmailResult =
  | { ok: true; messageId: string | null }
  | { ok: false; error: string };

export async function sendCandidateEmail(
  input: SendCandidateEmailInput
): Promise<SendCandidateEmailResult> {
  const recipientError = emailDeliveryValidationMessage(input.to);
  if (recipientError) return { ok: false, error: recipientError };
  let config: ReturnType<typeof requireResendConfig>;
  try {
    config = requireResendConfig();
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Email is not configured";
    return { ok: false, error: msg };
  }

  const subject = sanitizeEmailSubject(input.subject);
  const bodyText = sanitizeEmailBody(input.body);
  if (!subject) return { ok: false, error: "Subject is required" };
  if (!bodyText) return { ok: false, error: "Message body is required" };

  const html =
    input.bodyHtml?.trim() && input.bodyHtml.trim().length > 0
      ? sanitizeEmailBody(input.bodyHtml)
      : plainTextToHtml(bodyText);

  const resend = new Resend(config.apiKey);

  try {
    const { data, error } = await resend.emails.send({
      from: config.fromHeader,
      to: input.to.trim(),
      subject,
      html,
      text: bodyText,
      ...(config.replyTo ? { reply_to: config.replyTo } : {}),
    });

    if (error) {
      console.error("[communication/email] Resend error", { name: error.name });
      return { ok: false, error: "Email could not be sent. Check the recipient address and your email integration, then try again." };
    }

    return { ok: true, messageId: data?.id ?? null };
  } catch (e) {
    console.error("[communication/email] send failed", { name: e instanceof Error ? e.name : "UnknownError" });
    return { ok: false, error: "Email could not be sent. Check the recipient address and your email integration, then try again." };
  }
}
