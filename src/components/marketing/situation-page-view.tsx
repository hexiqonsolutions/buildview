import { Suspense } from "react";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { TrackedLink } from "@/components/analytics/tracked-link";
import { ViewContentTracker } from "@/components/analytics/view-content-tracker";
import { EnquiryForm } from "@/components/marketing/enquiry-form";
import { FaqSection } from "@/components/marketing/faq-section";
import { ProcessTimeline } from "@/components/marketing/process-timeline";
import { Section } from "@/components/marketing/section";
import { SectionHeader } from "@/components/marketing/section-header";
import { ServicePageHero } from "@/components/marketing/service-page-hero";
import { Button } from "@/components/ui/button";
import type { SituationPage } from "@/lib/marketing/situation-pages";

export function SituationPageView({ page }: { page: SituationPage }) {
  const slug = page.path.slice(1);
  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [{ question: page.question, answer: page.answer }, ...page.faqs].map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      <ViewContentTracker contentName={slug} contentCategory="situation" />

      <ServicePageHero
        eyebrow={page.eyebrow}
        headline={page.headline}
        description={page.intro}
        primaryCta={{ href: "#enquiry", label: page.cta, eventLabel: `${slug}_hero` }}
        secondaryCta={{ href: "#sample", label: "See a sample scan" }}
      />

      <Section containerClassName="max-w-3xl">
        <h2 className="font-display text-2xl font-bold tracking-tight text-brand-primary dark:text-white md:text-3xl">
          {page.question}
        </h2>
        <p className="mt-4 border-l-4 border-brand-accent pl-5 text-lg leading-relaxed text-slate-700 dark:text-slate-300">
          {page.answer}
        </p>
      </Section>

      <Section variant="muted">
        <SectionHeader title={page.problemTitle} />
        <div className="grid gap-5 md:grid-cols-3">
          {page.problems.map((item) => (
            <article
              key={item.title}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-soft dark:border-slate-800 dark:bg-slate-950"
            >
              <h3 className="font-display text-lg font-semibold text-brand-primary dark:text-white">
                {item.title}
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                {item.body}
              </p>
            </article>
          ))}
        </div>
      </Section>

      <Section id="sample" className="scroll-mt-20">
        <SectionHeader title="Stop explaining. Start showing." />
        <figure className="mx-auto max-w-5xl overflow-hidden rounded-3xl border border-slate-200 bg-slate-950 shadow-soft dark:border-slate-800">
          <video
            className="aspect-[21/10] w-full object-cover"
            src={`${page.video.src}#t=0.5`}
            controls
            muted
            loop
            playsInline
            preload="metadata"
            aria-label={`${page.video.label} sample walkthrough video`}
          />
          <figcaption className="border-t border-white/10 px-5 py-4 text-sm text-slate-300">
            {page.video.caption}
          </figcaption>
        </figure>
      </Section>

      <Section variant="muted">
        <SectionHeader title={page.getsTitle} />
        <ul className="mx-auto grid max-w-4xl gap-x-10 gap-y-5 sm:grid-cols-2">
          {page.gets.map((item) => (
            <li key={item} className="flex gap-3 text-slate-700 dark:text-slate-300">
              <Check className="mt-1 h-5 w-5 shrink-0 text-brand-accent-dark" aria-hidden />
              {item}
            </li>
          ))}
        </ul>
      </Section>

      <Section>
        <SectionHeader title="How it works" />
        <ProcessTimeline steps={[...page.steps]} />
        <div className="mt-12 text-center">
          <Button variant="accent" size="lg" className="shadow-soft" asChild>
            <TrackedLink href="#enquiry" eventLabel={`${slug}_steps`}>
              {page.cta} <ArrowRight className="h-5 w-5" />
            </TrackedLink>
          </Button>
        </div>
      </Section>

      <Section variant="muted">
        <SectionHeader title="Common questions" />
        <FaqSection items={[...page.faqs]} />
      </Section>

      <Section id="enquiry" className="scroll-mt-20">
        <div className="mx-auto max-w-xl">
          <SectionHeader
            title={page.cta}
            description="Your name and number are enough. We call or WhatsApp you within one business day."
            className="mb-8"
          />
          <div className="surface-card p-6 sm:p-8">
            <Suspense
              fallback={<div className="h-96 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />}
            >
              <EnquiryForm page={page.path} roles={page.roles} need={page.need} submitLabel={page.cta} />
            </Suspense>
          </div>
          <p className="mt-6 text-center text-sm text-slate-600 dark:text-slate-400">
            Prefer to pick a time?{" "}
            <Link href="/contact#book-demo" className="font-medium underline hover:text-brand-accent-dark">
              Book a demo slot
            </Link>
          </p>
          {page.note ? (
            <p className="mt-4 text-center text-sm text-slate-500">{page.note}</p>
          ) : null}
          <p className="mt-4 text-center text-sm">
            <Link
              href={page.related.href}
              className="font-medium text-brand-primary underline hover:text-brand-accent-dark dark:text-white"
            >
              {page.related.label}
            </Link>
          </p>
        </div>
      </Section>
    </>
  );
}
