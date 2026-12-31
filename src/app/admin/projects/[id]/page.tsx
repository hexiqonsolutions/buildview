import { notFound } from "next/navigation";
import Link from "next/link";
import { getClients } from "@/lib/data/clients";
import { getProjectInvoices } from "@/lib/data/invoices";
import { getProjectDetail, getProjectTeam, getProjectWithClient } from "@/lib/data/projects";
import { getProgressionTimeline } from "@/lib/data/progression-timeline";
import { getProjectProgression } from "@/lib/data/progression";
import { materialsReady } from "@/lib/data/materials";
import { EditProjectDetailsDialog } from "@/components/admin/edit-project-details-dialog";
import { getProjectSpatialHierarchy } from "@/lib/actions/buildings";
import { getProjectMediaAdmin } from "@/lib/actions/project-media";
import { PropertyDetailsEditor } from "@/components/admin/projects/property-details-editor";
import { getPropertyEditorData } from "@/lib/actions/property-details";

/** Multi-photo portfolio uploads need more than the default serverless window. */
export const maxDuration = 60;
import { getCurrentUser } from "@/lib/actions/auth";
import { canCommentOnProject, canUploadMatterport, canViewProgression } from "@/lib/auth/permissions";
import { ProjectWorkspaceTabs } from "@/components/admin/projects/project-workspace-tabs";
import { ProjectMatterportUploader } from "@/components/projects/project-matterport-uploader";
import { ClientWorkspaceSync } from "@/components/admin/workspace/client-workspace-sync";
import { OpsWorkspaceBanner } from "@/components/admin/ops/ops-workspace-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Building2, Home, Pencil, Upload } from "lucide-react";
import { formatDate } from "@/lib/utils";
import {
  CLIENT_DASHBOARD_TYPE_LABELS,
  isPropertyDashboard,
  isShowcaseDashboard,
} from "@/lib/portal/dashboard-type";
import { ProjectMediaManager } from "@/components/admin/projects/project-media-manager";

export default async function AdminProjectDetailPage({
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

  const projectData = await getProjectWithClient(id);
  if (!projectData) notFound();

  const { project, client } = projectData;
  const isPortfolioClient = isShowcaseDashboard(client?.dashboard_type);
  const isPropertyClient = isPropertyDashboard(client?.dashboard_type);
  const currentUser = await getCurrentUser().catch(() => null);
  const allowProgression =
    !isPortfolioClient && currentUser ? canViewProgression(currentUser.role) : false;

  const [detail, invoices, spatialHierarchy, team, projectMedia, clients, progression, propertyData, progressionTimeline, allowMaterials] =
    await Promise.all([
      getProjectDetail(id),
      getProjectInvoices(id),
      getProjectSpatialHierarchy(id),
      getProjectTeam(id).catch(() => []),
      getProjectMediaAdmin(id).catch(() => null),
      getClients().catch(() => []),
      allowProgression
        ? getProjectProgression(id, floorSelections).catch(() => null)
        : Promise.resolve(null),
      isPropertyClient ? getPropertyEditorData(id).catch(() => null) : Promise.resolve(null),
      allowProgression ? getProgressionTimeline(id) : Promise.resolve([]),
      isPortfolioClient ? Promise.resolve(false) : materialsReady(),
    ]);
  const latestTour = detail.tours[0] ?? null;

  const allowMatterportUpload = currentUser ? canUploadMatterport(currentUser.role) : false;
  const showComments =
    !isPortfolioClient && currentUser ? canCommentOnProject(currentUser.role) : false;

  return (
    <div className="animate-fade-in space-y-6">
      <ClientWorkspaceSync clientId={client?.id} projectId={project.id} />

      <Button variant="ghost" size="sm" asChild className="-ml-2 text-slate-500">
        <Link href="/admin/projects">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Project Manager
        </Link>
      </Button>

      <OpsWorkspaceBanner />

      <div className="ops-card p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800">
              <Building2 className="h-6 w-6 text-slate-500" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Project Workspace
              </p>
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                {project.name}
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                {client?.company_name || client?.name} · {project.location || "No location"}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {isPortfolioClient ? (
                  <Badge variant="outline">
                    {CLIENT_DASHBOARD_TYPE_LABELS[client?.dashboard_type ?? "portfolio"]}
                  </Badge>
                ) : (
                  <Badge className="capitalize">{project.status.replace(/_/g, " ")}</Badge>
                )}
                {!isPortfolioClient && project.start_date && (
                  <Badge variant="outline">Started {formatDate(project.start_date)}</Badge>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {isPropertyClient ? (
              <Button asChild size="sm" className="ops-btn-primary h-9">
                <Link href={`/admin/projects/${project.id}?tab=property`}>
                  <Home className="mr-1.5 h-4 w-4" />
                  Property details
                </Link>
              </Button>
            ) : null}
            <EditProjectDetailsDialog
              project={project}
              clients={clients}
              trigger={
                <Button variant="outline" size="sm" className="h-9">
                  <Pencil className="mr-1.5 h-4 w-4" />
                  Edit Project
                </Button>
              }
            />
            {client && (
              <Button variant="outline" size="sm" asChild>
                <Link href={`/admin/clients/${client.id}`}>Client workspace</Link>
              </Button>
            )}
            {allowMatterportUpload && (
              <ProjectMatterportUploader
                projectId={project.id}
                variant="default"
                triggerClassName="ops-btn-primary h-9"
              />
            )}
            <Button asChild size="sm" variant="outline" className="h-9">
              <Link href={`/admin/upload?project=${project.id}`}>
                <Upload className="mr-1.5 h-4 w-4" />
                Upload
              </Link>
            </Button>
          </div>
        </div>
      </div>

      {isPortfolioClient && !isPropertyClient && projectMedia?.isPortfolio ? (
        <ProjectMediaManager projectId={project.id} initialMedia={projectMedia.media} />
      ) : null}

      <ProjectWorkspaceTabs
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
        allowInvoices
        progression={allowProgression ? progression : null}
        allowProgression={allowProgression}
        allowMaterials={allowMaterials}
        comments={detail.comments}
        currentUserId={currentUser?.id}
        showComments={showComments}
        propertyTab={
          isPropertyClient && propertyData ? (
            <PropertyDetailsEditor
              key={propertyData.details?.updated_at ?? "new"}
              projectId={project.id}
              initial={propertyData}
              media={projectMedia?.media ?? { videos: [], photos: [] }}
              tourUrl={latestTour?.matterport_url ?? null}
              tourName={latestTour?.name ?? null}
            />
          ) : undefined
        }
      />
    </div>
  );
}
