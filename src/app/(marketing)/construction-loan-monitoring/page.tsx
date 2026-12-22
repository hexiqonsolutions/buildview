import type { Metadata } from "next";
import { SituationPageView } from "@/components/marketing/situation-page-view";
import { lenderPage } from "@/lib/marketing/situation-pages";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({ ...lenderPage.seo, path: lenderPage.path });

export default function Page() {
  return <SituationPageView page={lenderPage} />;
}
