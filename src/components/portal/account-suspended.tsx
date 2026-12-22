import { ArrowUpRight, Clock3, LogOut, Mail, Phone, ShieldAlert } from "lucide-react";
import { BrandLogo } from "@/components/brand/brand-logo";
import { signOut } from "@/lib/actions/auth";
import { CLIENT_SUSPENDED_MESSAGE } from "@/lib/auth/client-suspension";
import { siteConfig } from "@/lib/site-config";

export function AccountSuspended({ userName }: { userName: string }) {
  const { email, phone } = siteConfig.contact;
  const mailto = `mailto:${email}?subject=${encodeURIComponent("Account suspended - payment")}`;
  const tel = `tel:${phone.replace(/\s+/g, "")}`;
  const firstName = userName.split(" ")[0] || userName;

  return (
    <div className="relative isolate flex min-h-screen flex-col items-center justify-center overflow-hidden bg-slate-950 px-5 py-12">
      {/* Gradient background */}
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-br from-slate-950 via-slate-900 to-[#0c1f14]" />
      <div aria-hidden className="absolute -left-40 -top-40 -z-10 h-[34rem] w-[34rem] rounded-full bg-lime-400/20 blur-[120px]" />
      <div aria-hidden className="absolute -bottom-48 -right-40 -z-10 h-[36rem] w-[36rem] rounded-full bg-emerald-500/15 blur-[130px]" />
      <div aria-hidden className="absolute left-1/2 top-1/3 -z-10 h-72 w-72 -translate-x-1/2 rounded-full bg-amber-400/10 blur-[100px]" />
      <div
        aria-hidden
        className="absolute inset-0 -z-10 opacity-[0.07] [background-image:linear-gradient(to_right,white_1px,transparent_1px),linear-gradient(to_bottom,white_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]"
      />

      <BrandLogo href="/" size="2xl" tone="onDark" className="mb-8" />

      <main className="w-full max-w-xl overflow-hidden rounded-3xl bg-white shadow-2xl shadow-black/40 ring-1 ring-white/10 dark:bg-slate-900">
        <div aria-hidden className="h-1.5 bg-gradient-to-r from-amber-400 via-orange-400 to-amber-500" />

        <div className="px-6 pb-7 pt-8 sm:px-10">
          <div className="flex flex-col items-center text-center">
            <div className="relative">
              <div aria-hidden className="absolute inset-0 rounded-2xl bg-amber-300/40 blur-xl" />
              <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-lg shadow-amber-500/30">
                <ShieldAlert className="h-8 w-8" aria-hidden />
              </div>
            </div>

            <span className="mt-6 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30">
              <Clock3 className="h-3.5 w-3.5" aria-hidden />
              Payment pending
            </span>

            <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
              Account suspended
            </h1>
            <p className="mt-2 text-base font-medium text-slate-700 dark:text-slate-200">Hi {firstName},</p>
            <p className="mt-3 max-w-sm text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
              {CLIENT_SUSPENDED_MESSAGE} Your projects, walkthroughs and reports are safe and will be
              available again as soon as your account is reactivated.
            </p>
          </div>

          <div className="mt-8">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
              Contact BuildView accounts
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <a
                href={mailto}
                className="group flex items-center gap-3 rounded-2xl border border-slate-200 p-4 transition-colors hover:border-lime-400 hover:bg-lime-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-500 dark:border-slate-700 dark:hover:bg-lime-500/5"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-lime-100 text-lime-700 dark:bg-lime-500/15 dark:text-lime-300">
                  <Mail className="h-5 w-5" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">Email us</span>
                  <span className="block break-all text-xs text-slate-500 dark:text-slate-400">{email}</span>
                </span>
              </a>
              <a
                href={tel}
                className="group flex items-center gap-3 rounded-2xl border border-slate-200 p-4 transition-colors hover:border-lime-400 hover:bg-lime-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-500 dark:border-slate-700 dark:hover:bg-lime-500/5"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-lime-100 text-lime-700 dark:bg-lime-500/15 dark:text-lime-300">
                  <Phone className="h-5 w-5" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">Call us</span>
                  <span className="block break-all text-xs text-slate-500 dark:text-slate-400">{phone}</span>
                </span>
              </a>
            </div>
          </div>

          <a
            href={mailto}
            className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-500 focus-visible:ring-offset-2 dark:bg-lime-400 dark:text-slate-900 dark:hover:bg-lime-300"
          >
            Contact accounts to restore access
            <ArrowUpRight className="h-4 w-4" aria-hidden />
          </a>

          <form action={signOut} className="mt-3">
            <button
              type="submit"
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <LogOut className="h-4 w-4" aria-hidden />
              Sign out
            </button>
          </form>
        </div>
      </main>

      <p className="mt-8 max-w-md text-center text-xs text-slate-400">
        © {new Date().getFullYear()} {siteConfig.name}. Already paid? Email us the payment reference and we&apos;ll restore access.
      </p>
    </div>
  );
}
