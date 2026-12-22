"use server";

import { headers } from "next/headers";
import { emailConfig, isContactEmailEnabled } from "@/lib/email/config";
import { consumeRateLimit, formatRetryAfter, getClientIp } from "@/lib/rate-limit";
import { validateFormData } from "@/lib/validations/parse";
import { sendTransactionalEmail } from "@/lib/email/send";
import { ENQUIRY_NEEDS, ENQUIRY_ROLES } from "@/lib/marketing/enquiry-options";
import { siteConfig } from "@/lib/site-config";
import {
  contactFormSchema,
  formatContactEmailBody,
} from "@/lib/validations/contact";

export type ContactActionState = {
  error?: string;
  success?: string;
};

export async function submitContact(
  _prevState: ContactActionState,
  formData: FormData
): Promise<ContactActionState> {
  if (formData.get("_gotcha")) {
    return {
      success:
        "Thank you. We will call or WhatsApp you within one business day.",
    };
  }

  const parsed = validateFormData(contactFormSchema, formData);

  if (!parsed.success) {
    return { error: parsed.error };
  }

  const limit = await consumeRateLimit("publicContact", getClientIp(await headers()));
  if (!limit.allowed) {
    return {
      error: `You've sent several messages recently. Please wait ${formatRetryAfter(limit.retryAfterSeconds)} or email us at ${siteConfig.contact.email}.`,
    };
  }

  const data = parsed.data;

  if (isContactEmailEnabled()) {
    const sent = await sendTransactionalEmail({
      to: emailConfig.contactToEmail,
      subject: `[BuildView] ${ENQUIRY_ROLES[data.role]}: ${ENQUIRY_NEEDS[data.need]} (${data.name})`,
      text: formatContactEmailBody(data),
    });

    if (!sent.ok) {
      return {
        error: "Unable to send your enquiry right now. Please send it on WhatsApp instead.",
      };
    }
  } else if (process.env.NODE_ENV === "development") {
    console.info("[BuildView contact]", formatContactEmailBody(data));
  } else {
    return {
      error: "Unable to send your enquiry right now. Please send it on WhatsApp instead.",
    };
  }

  return {
    success:
      "Thank you. We will call or WhatsApp you within one business day.",
  };
}
