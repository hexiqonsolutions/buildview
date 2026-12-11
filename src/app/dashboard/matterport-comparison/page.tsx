import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Columns2, Loader2 } from "lucide-react";
import { getComparisonProjectsData, listSavedComparisons } from "@/lib/actions/comparison";
import { getCurrentUser } from "@/lib/actions/auth";
import { getPortalWorkspaceBootstrap } from "@/lib/data/workspace";
import { CompareProgressHub } from "@/components/compare/compare-progress-hub";
import { IntelPage } from "@/components/intel/pages/intel-page";
import { isShowcaseDashboard } from "@/lib/portal/dashboard-type";
import { getPartnerAd } from "@/lib/sponsors/server";
import { PartnerSpot } from "@/components/sponsors/partner-spot";

export default async function MatterportComparisonPage() {
  const bootstrap = await getPortalWorkspaceBootstrap();
  if (isShowcaseDashboard(bootstrap.dashboardType)) {
    redirect("/dashboard");
  }

  const [initialData, user, initialSaved, partner] = await Promise.all([
    getComparisonProjectsData(),
    getCurrentUser(),
    listSavedComparisons(),
    getPartnerAd("compare", { clientId: bootstrap.clientId }),
  ]);
  const isAdmin = user?.role === "super_admin";

  return (
    <IntelPage
      title="Compare Progress"
      description="Compare any two site visits and understand how the project has changed."
      icon={Columns2}
      eyebrow="Virtual Tours"
    >
      {partner ? <PartnerSpot ad={partner} variant="band" className="mb-4" /> : null}
      <Suspense
        fallback={
          <div className="intel-card flex justify-center py-20">
            <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
          </div>
        }
      >
        <CompareProgressHub
          initialData={initialData}
          initialSaved={initialSaved}
          isAdmin={isAdmin}
          partner={partner}
        />
      </Suspense>
    </IntelPage>
  );
}
