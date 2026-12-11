import { Megaphone } from "lucide-react";
import { getSponsorAdminData } from "@/lib/actions/sponsors";
import { OpsWorkspacePage } from "@/components/admin/ops/ops-workspace-page";
import { SponsorControlPanel } from "@/components/admin/sponsors/sponsor-control-panel";

export const dynamic = "force-dynamic";

export default async function AdminSponsorsPage() {
  const data = await getSponsorAdminData();
  return (
    <OpsWorkspacePage
      title="Advertisements"
      description="Every partner spot across the website, portal, emails and reports. A slot shows nothing until it has a live sponsor inside its dates."
      icon={Megaphone}
      showBanner={false}
    >
      <SponsorControlPanel data={data} />
    </OpsWorkspacePage>
  );
}
