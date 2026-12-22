import { z } from "zod";
import {
  ENQUIRY_NEEDS,
  ENQUIRY_ROLES,
  ENQUIRY_SIZES,
  type EnquiryNeed,
  type EnquiryRole,
} from "@/lib/marketing/enquiry-options";
import { optional, optionalText, personName, phone } from "@/lib/validations/primitives";

type Size = keyof typeof ENQUIRY_SIZES;
const keys = <T extends string>(options: Record<T, string>) => Object.keys(options) as [T, ...T[]];

export const contactFormSchema = z
  .object({
    name: personName("Name"),
    phone: phone("Contact number"),
    role: z.enum(keys<EnquiryRole>(ENQUIRY_ROLES), {
      errorMap: () => ({ message: "Please select who you are" }),
    }),
    need: z.enum(keys<EnquiryNeed>(ENQUIRY_NEEDS), {
      errorMap: () => ({ message: "Please select what you need" }),
    }),
    size: optional(z.enum(keys<Size>(ENQUIRY_SIZES))),
    message: optionalText("Message", { max: 5000, multiline: true }),
    /** Which page the enquiry came from, so leads can be traced to a page. */
    page: optionalText("Page", { max: 120, pattern: /^\/[a-z0-9/-]*$/ }),
    /** Honeypot — must be empty (filled-in submissions are dropped before validation). */
    _gotcha: z.literal("").optional(),
  })
  .strict();

type ContactFormInput = z.infer<typeof contactFormSchema>;

export function formatContactEmailBody(data: ContactFormInput): string {
  return [
    `New enquiry from ${data.name}`,
    "",
    `Phone: ${data.phone}`,
    `They are a: ${ENQUIRY_ROLES[data.role]}`,
    `They need: ${ENQUIRY_NEEDS[data.need]}`,
    `Project size: ${data.size ? ENQUIRY_SIZES[data.size] : "Not provided"}`,
    `Came from page: ${data.page ?? "Unknown"}`,
    ...(data.message ? ["", "Message:", data.message] : []),
  ].join("\n");
}
