import type { Metadata } from "next";
import { SituationPageView } from "@/components/marketing/situation-page-view";
import { interiorPage } from "@/lib/marketing/situation-pages";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({ ...interiorPage.seo, path: interiorPage.path });

export default function Page() {
  return <SituationPageView page={interiorPage} />;
}
