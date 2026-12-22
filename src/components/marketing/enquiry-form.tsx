"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, MessageCircle, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { submitContact, type ContactActionState } from "@/lib/actions/contact";
import { analyticsEvents } from "@/lib/analytics/events";
import { trackEvent } from "@/lib/analytics/track";
import {
  ENQUIRY_NEEDS,
  ENQUIRY_ROLES,
  ENQUIRY_SIZES,
  NEED_FROM_INTEREST,
  type EnquiryNeed,
  type EnquiryRole,
} from "@/lib/marketing/enquiry-options";
import { getWhatsAppUrl } from "@/lib/site-config";

const initialState: ContactActionState = {};

function SelectField({
  id,
  label,
  options,
  value,
  onChange,
  required,
}: {
  id: string;
  label: string;
  options: Record<string, string>;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        {label}
        {required ? null : <span className="font-normal text-slate-500"> (optional)</span>}
      </Label>
      <select
        id={id}
        name={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-base text-slate-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-accent dark:border-slate-700 dark:bg-slate-950 dark:text-white md:text-sm"
      >
        <option value="">Select</option>
        {Object.entries(options).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Short enquiry form. On a situation page we already know who the visitor is and
 * what they need, so `role` and `need` are passed in and those questions are hidden.
 */
export function EnquiryForm({
  page,
  roles,
  need: presetNeed,
  submitLabel = "Request a demonstration",
  withMessage = false,
}: {
  page: string;
  /** One role hides the question; several show only those choices. */
  roles?: readonly EnquiryRole[];
  need?: EnquiryNeed;
  submitLabel?: string;
  withMessage?: boolean;
}) {
  const interest = useSearchParams().get("interest") ?? "";
  const [state, formAction, pending] = useActionState(submitContact, initialState);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<string>(roles?.length === 1 ? roles[0] : "");
  const [need, setNeed] = useState<string>(presetNeed ?? NEED_FROM_INTEREST[interest] ?? "");
  const [size, setSize] = useState("");
  const [message, setMessage] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (!state.success) return;
    trackEvent(analyticsEvents.contact, { page });
    trackEvent(analyticsEvents.lead, { page });
  }, [state, page]);

  function onStart() {
    if (started.current) return;
    started.current = true;
    trackEvent(analyticsEvents.ctaClick, { cta: "enquiry_form_start", href: page });
  }

  // Submitted by hand: with <form action>, React clears the dropdowns after an error.
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  }

  const roleOptions = roles
    ? Object.fromEntries(roles.map((key) => [key, ENQUIRY_ROLES[key]]))
    : ENQUIRY_ROLES;

  const whatsAppText = [
    `Hi BuildView, ${name ? `I'm ${name}. ` : ""}I'd like to know more.`,
    role ? `I am a: ${ENQUIRY_ROLES[role as EnquiryRole]}` : "",
    need ? `I need: ${ENQUIRY_NEEDS[need as EnquiryNeed]}` : "",
    size ? `Project size: ${ENQUIRY_SIZES[size as keyof typeof ENQUIRY_SIZES]}` : "",
    message,
  ]
    .filter(Boolean)
    .join("\n");

  if (state.success) {
    return (
      <div className="flex flex-col items-center py-12 text-center" role="status">
        <CheckCircle2 className="h-12 w-12 text-brand-accent-dark" aria-hidden />
        <h3 className="mt-4 font-display text-xl font-semibold text-brand-primary dark:text-white">
          Enquiry sent
        </h3>
        <p className="mt-2 max-w-sm text-sm text-slate-600 dark:text-slate-400">{state.success}</p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} onFocus={onStart} className="space-y-5">
      <input
        type="text"
        name="_gotcha"
        tabIndex={-1}
        autoComplete="off"
        className="hidden"
        aria-hidden="true"
      />
      <input type="hidden" name="page" value={page} />

      <div className="space-y-2">
        <Label htmlFor="name">Name</Label>
        <Input
          id="name"
          name="name"
          autoComplete="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          className="h-11"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="phone">Contact number</Label>
        <Input
          id="phone"
          name="phone"
          type="tel"
          autoComplete="tel"
          placeholder="+91"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          required
          className="h-11"
        />
      </div>

      {roles?.length === 1 ? (
        <input type="hidden" name="role" value={roles[0]} />
      ) : (
        <SelectField id="role" label="I am a" options={roleOptions} value={role} onChange={setRole} required />
      )}
      {presetNeed ? (
        <input type="hidden" name="need" value={presetNeed} />
      ) : (
        <SelectField id="need" label="What do you need?" options={ENQUIRY_NEEDS} value={need} onChange={setNeed} required />
      )}
      <SelectField id="size" label="Project size" options={ENQUIRY_SIZES} value={size} onChange={setSize} />

      {withMessage ? (
        <div className="space-y-2">
          <Label htmlFor="message">
            Message<span className="font-normal text-slate-500"> (optional)</span>
          </Label>
          <Textarea
            id="message"
            name="message"
            rows={3}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            className="resize-none"
          />
        </div>
      ) : null}

      {state.error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-400"
        >
          {state.error}
        </p>
      ) : null}

      <Button type="submit" variant="accent" size="lg" className="w-full shadow-soft" disabled={pending}>
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        {pending ? "Sending…" : submitLabel}
      </Button>
      <Button size="lg" variant="outline" className="w-full" asChild>
        <a href={getWhatsAppUrl(whatsAppText)} target="_blank" rel="noopener noreferrer">
          <MessageCircle className="h-4 w-4" aria-hidden /> Send on WhatsApp instead
        </a>
      </Button>
      <p className="text-center text-xs text-slate-500">
        By submitting, you agree to our{" "}
        <a href="/privacy" className="underline hover:text-brand-accent-dark">
          Privacy Policy
        </a>
        .
      </p>
    </form>
  );
}
