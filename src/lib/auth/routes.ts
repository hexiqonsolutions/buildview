/**
 * BuildView route protection configuration.
 * Used by middleware and server-side layout guards.
 */

import type { UserRole } from "@/lib/types";
import { canAccessAdmin } from "@/lib/auth/permissions";

/** Marketing and public pages — no authentication required. */
const PUBLIC_ROUTE_PREFIXES = [
  "/",
  "/about",
  "/services",
  "/construction-intelligence",
  "/real-estate-showcase",
  "/interior-showcase",
  "/construction-progress-monitoring",
  "/360-interior-portfolio",
  "/project-visual-documentation",
  "/construction-loan-monitoring",
  "/projects",
  "/contact",
  "/privacy",
  "/terms",
  "/cookies",
  "/share",
] as const;

/** Auth pages for unauthenticated users (redirect away when signed in). */
const AUTH_ROUTES = ["/login", "/register", "/forgot-password"] as const;

/** Auth pages that require a valid Supabase session (e.g. password recovery). */
const SESSION_AUTH_ROUTES = ["/reset-password"] as const;

/** Client portal — requires authenticated, active user with an assigned workspace. */
const CLIENT_ROUTE_PREFIX = "/dashboard";

/** Waiting room for signed-in users who are not assigned a portal yet. */
const WELCOME_ROUTE_PREFIX = "/welcome";

/** Admin panel — requires authenticated BuildView staff. */
const ADMIN_ROUTE_PREFIX = "/admin";

/** API/auth callback routes that must bypass protection checks. */
const PUBLIC_API_PREFIXES = ["/auth/callback"] as const;

type RouteAccess = "public" | "auth" | "session-auth" | "client" | "welcome" | "admin";

function isPublicApiRoute(pathname: string): boolean {
  return PUBLIC_API_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function isAuthRoute(pathname: string): boolean {
  return AUTH_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

export function isSessionAuthRoute(pathname: string): boolean {
  return SESSION_AUTH_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
}

function isClientRoute(pathname: string): boolean {
  return (
    pathname === CLIENT_ROUTE_PREFIX ||
    pathname.startsWith(`${CLIENT_ROUTE_PREFIX}/`)
  );
}

function isWelcomeRoute(pathname: string): boolean {
  return (
    pathname === WELCOME_ROUTE_PREFIX ||
    pathname.startsWith(`${WELCOME_ROUTE_PREFIX}/`)
  );
}

function isAdminRoute(pathname: string): boolean {
  return (
    pathname === ADMIN_ROUTE_PREFIX ||
    pathname.startsWith(`${ADMIN_ROUTE_PREFIX}/`)
  );
}

export function isProtectedRoute(pathname: string): boolean {
  return isClientRoute(pathname) || isWelcomeRoute(pathname) || isAdminRoute(pathname);
}

function isPublicMarketingRoute(pathname: string): boolean {
  if (pathname === "/") return true;
  return PUBLIC_ROUTE_PREFIXES.some(
    (prefix) =>
      prefix !== "/" &&
      (pathname === prefix || pathname.startsWith(`${prefix}/`))
  );
}

export function getRouteAccess(pathname: string): RouteAccess {
  if (isPublicApiRoute(pathname) || isPublicMarketingRoute(pathname)) {
    return "public";
  }
  if (isAuthRoute(pathname)) return "auth";
  if (isSessionAuthRoute(pathname)) return "session-auth";
  if (isAdminRoute(pathname)) return "admin";
  if (isWelcomeRoute(pathname)) return "welcome";
  if (isClientRoute(pathname)) return "client";
  return "public";
}

/**
 * Default landing page after sign-in.
 * Unassigned client profiles go to /welcome until BuildView links a client or project.
 */
export function getDefaultRedirect(
  role: UserRole,
  options?: { hasPortalAccess?: boolean }
): string {
  if (canAccessAdmin(role)) return "/admin";
  if (options?.hasPortalAccess === false) return "/welcome";
  return "/dashboard";
}
