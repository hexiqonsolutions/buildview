import type { Metadata } from "next";
import { SituationPageView } from "@/components/marketing/situation-page-view";
import { pmcPage } from "@/lib/marketing/situation-pages";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({ ...pmcPage.seo, path: pmcPage.path });

export default function Page() {
  return <SituationPageView page={pmcPage} />;
}
