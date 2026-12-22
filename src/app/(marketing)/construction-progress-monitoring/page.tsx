import type { Metadata } from "next";
import { SituationPageView } from "@/components/marketing/situation-page-view";
import { builderPage } from "@/lib/marketing/situation-pages";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({ ...builderPage.seo, path: builderPage.path });

export default function Page() {
  return <SituationPageView page={builderPage} />;
}
