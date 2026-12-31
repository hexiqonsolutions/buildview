import { notFound } from "next/navigation";
import Link from "next/link";
import { getProjectInvoices } from "@/lib/data/invoices";
import { getProjectDetail, getProjectTeam, getProjectWithClient } from "@/lib/data/projects";
import { getProgressionTimeline } from "@/lib/data/progression-timeline";
import { getProjectProgression } from "@/lib/data/progression";
import { materialsReady } from "@/lib/data/materials";
import { getProjectSpatialHierarchy } from "@/lib/actions/buildings";
import { getProjectMedia } from "@/lib/actions/project-media";
import { getProjectBuyerProperty } from "@/lib/actions/property-details";
import { hasPropertyContent } from "@/lib/property/buyer-view";
import { ProjectHeader } from "@/components/projects/project-header";
import { ProjectHubTabs } from "@/components/intel/projects/project-hub-tabs";
import { IntelProjectContextBridge } from "@/components/intel/shell/intel-project-context";
import { getCurrentUser } from "@/lib/actions/auth";
import {
  can,
  canManageClientUploads,
  canCommentOnProject,
  canUploadMatterport,
  canCreateProjectIssue,
  canUpdateIssueStatus,
  canViewClientInvoices,
  canViewProgression,
} from "@/lib/auth/permissions";
import { getProjectProgressPercent } from "@/lib/utils";
import { getPartnerAd } from "@/lib/sponsors/server";
import { Button } from "@/components/ui/button";
import { Columns2, Upload } from "lucide-react";
import { isPropertyDashboard, isShowcaseDashboard } from "@/lib/portal/dashboard-type";

const EMPTY_DETAIL = {
  tours: [],
  reports: [],
  folders: [],
  documents: [],
  issues: [],
  timeline: [],
  comments: [],
} as Awaited<ReturnType<typeof getProjectDetail>>;

export default async function ProjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const asString = (v: string | string[] | undefined) =>
    typeof v === "string" ? v : null;
  const floorSelections = {
    preFloorId: asString(query.preFloor),
    // Legacy `?floor=` links keep selecting the Post-Slab floor.
    postFloorId: asString(query.postFloor) ?? asString(query.floor),
  };

  const projectData = await getProjectWithClient(id).catch(() => null);
  if (!projectData) notFound();

  const { project, client } = projectData;
  const isPortfolioClient = isShowcaseDashboard(client?.dashboard_type);
  const userEarly = await getCurrentUser().catch(() => null);
  const allowProgression =
    !isPortfolioClient && userEarly ? canViewProgression(userEarly.role) : false;

  const [detail, invoices, spatialHierarchy, team, media, progression, propertyView, progressionTimeline, reportsPartner, allowMaterials] =
    await Promise.all([
      getProjectDetail(id).catch(() => EMPTY_DETAIL),
      getProjectInvoices(id).catch(() => []),
      getProjectSpatialHierarchy(id).catch(() => ({ buildings: [] as never[] })),
      getProjectTeam(id).catch(() => []),
      getProjectMedia(id).catch(() => ({ videos: [], photos: [] })),
      allowProgression
        ? getProjectProgression(id, floorSelections).catch(() => null)
        : Promise.resolve(null),
      isPropertyDashboard(client?.dashboard_type) ? getProjectBuyerProperty(id) : Promise.resolve(null),
      allowProgression ? getProgressionTimeline(id) : Promise.resolve([]),
      isPortfolioClient ? Promise.resolve(null) : getPartnerAd("reports_tab", { clientId: client?.id ?? project.client_id }),
      isPortfolioClient ? Promise.resolve(false) : materialsReady(),
    ]);
  const property = propertyView && hasPropertyContent(propertyView) ? propertyView : null;

  const user = userEarly;
  const latestTour = detail.tours[0];
  const latestScanDate = latestTour?.capture_date ?? latestTour?.created_at ?? null;
  const headerProgress =
    allowProgression && progression != null
      ? progression.overallPercent
      : getProjectProgressPercent(project.status);
  const allowMatterportUpload = user ? canUploadMatterport(user.role) : false;
  const canManageUploads = user
    ? canManageClientUploads(user.role) || can(user.role, "upload", "upload")
    : false;
  const canUploadContent = user
    ? can(user.role, "upload", "reports") || canManageClientUploads(user.role)
    : false;
  const allowIssueStatusUpdate = user ? canUpdateIssueStatus(user.role) : false;
  const allowCreateIssue = user ? canCreateProjectIssue(user.role) : false;
  const allowInvoices = user ? canViewClientInvoices(user.role) : false;
  const canUpdateStatus = user ? can(user.role, "update", "projects") : false;
  const showComments = user ? canCommentOnProject(user.role) : false;

  return (
    <div className="space-y-6">
      <IntelProjectContextBridge
        projectId={project.id}
        projectName={project.name}
        progress={headerProgress}
        latestScanDate={latestScanDate}
      />
      <ProjectHeader
        project={project}
        client={client}
        latestTour={detail.tours[0] ?? null}
        progressOverride={
          allowProgression && progression != null ? progression.overallPercent : null
        }
        hideProgress={isPortfolioClient}
        canUpdateStatus={canUpdateStatus}
        actions={
          !isPortfolioClient || canManageUploads ? (
            <>
              {!isPortfolioClient ? (
                detail.tours.length > 1 ? (
                  <Button asChild size="sm" className="bg-lime-400 font-semibold text-slate-950 shadow-sm hover:bg-lime-300">
                    <Link
                      href={`/dashboard/matterport-comparison?project=${project.id}&scanA=${detail.tours[1].id}&scanB=${detail.tours[0].id}`}
                      title="Compare the latest scan with the one before it, side by side"
                    >
                      <Columns2 className="mr-1.5 h-4 w-4" />
                      Compare scans
                    </Link>
                  </Button>
                ) : (
                  <span
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-dashed border-slate-300 px-3 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400"
                    title="Compare opens once this project has two 360° scans"
                  >
                    <Columns2 className="h-4 w-4" aria-hidden />
                    Compare scans · needs 2 scans
                  </span>
                )
              ) : null}
              {canManageUploads ? (
                <Button asChild size="sm" className="bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100">
                  <Link href={`/dashboard/projects/${project.id}/upload`}>
                    <Upload className="mr-1.5 h-4 w-4" />
                    Upload
                  </Link>
                </Button>
              ) : null}
            </>
          ) : undefined
        }
      />
      <div id="project-walkthrough">
        <ProjectHubTabs
          projectId={project.id}
          projectName={project.name}
          spatialHierarchy={spatialHierarchy}
          tours={detail.tours}
          reports={detail.reports}
          folders={detail.folders}
          documents={detail.documents}
          issues={detail.issues}
          timeline={detail.timeline}
          progressionTimeline={progressionTimeline}
          invoices={invoices}
          team={team}
          canUploadMatterport={allowMatterportUpload}
          allowIssueStatusUpdate={allowIssueStatusUpdate}
          allowCreateIssue={allowCreateIssue}
          allowInvoices={allowInvoices}
          canUploadContent={canUploadContent}
          media={media}
          progression={allowProgression ? progression : null}
          allowProgression={allowProgression}
          allowMaterials={allowMaterials}
          comments={detail.comments}
          currentUserId={user?.id}
          showComments={showComments}
          property={property}
          reportsPartner={reportsPartner}
        />
      </div>
    </div>
  );
}
