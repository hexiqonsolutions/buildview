import type { MetadataRoute } from "next";
import { marketingRoutes } from "@/lib/integrations";
import { siteConfig } from "@/lib/site-config";

const priorities: Record<string, number> = {
  "": 1,
  "/contact": 0.9,
  "/construction-intelligence": 0.9,
  "/real-estate-showcase": 0.9,
  "/interior-showcase": 0.9,
  "/construction-progress-monitoring": 0.9,
  "/360-interior-portfolio": 0.9,
  "/project-visual-documentation": 0.9,
  "/construction-loan-monitoring": 0.9,
  "/links": 0.85,
  "/services": 0.85,
  "/projects": 0.8,
  "/about": 0.75,
};

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = siteConfig.url;

  return marketingRoutes.map((path) => ({
    url: `${baseUrl}${path}`,
    lastModified: new Date(),
    changeFrequency: path === "" ? "weekly" : "monthly",
    priority: priorities[path] ?? 0.7,
  }));
}
