"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Camera,
  FileText,
  FolderOpen,
  ImageIcon,
  Calendar,
  ReceiptIndianRupee,
  Loader2,
  CheckCircle2,
  Upload,
  AlertCircle,
  AlertTriangle,
  ChevronRight,
  ChevronLeft,
  Sparkles,
  Home,
  ArrowRight,
} from "lucide-react";
import { useAdminWorkspace, useOptionalAdminWorkspace } from "@/components/admin/workspace/admin-workspace-provider";
import { useOptionalPortalWorkspace } from "@/components/portal/workspace/portal-workspace-provider";
import {
  attachSitePhotosWithAutomation,
  beginInvoiceUploadWithAutomation,
  finalizeInvoiceUploadWithAutomation,
  uploadDocumentWithAutomation,
  uploadIssueWithAutomation,
  uploadMatterportWithAutomation,
  uploadReportWithAutomation,
  uploadTimelineUpdateWithAutomation,
  type UploadCategory,
  type UploadResult,
} from "@/lib/actions/upload-orchestrator";
import { attachIssueImages } from "@/lib/issues/attach-images";
import {
  categoryIsInvoice,
  categoryIsIssue,
  categoryIsTimelineOnly,
  categoryNeedsFile,
  categoryNeedsMatterportUrl,
  DOC_CATEGORY_MAP,
  getAutomationPreview,
  REPORT_TYPE_CATEGORIES,
  resolveUploadCategoryFromParam,
  WIZARD_STEPS,
  type UploadWizardStep,
} from "@/lib/admin/upload-type-config";
import {
  uploadDocumentFile,
  uploadInvoiceFile,
  uploadReportFile,
  uploadTimelinePhotoFile,
} from "@/lib/supabase/storage";
import { isValidMatterportUrl } from "@/lib/matterport";
import { validateDocumentFile } from "@/lib/validations/document";
import { validateIssueImageFiles } from "@/lib/validations/issue";
import { validateReportFile } from "@/lib/validations/report";
import { LIMITS } from "@/lib/validations/primitives";
import { ISSUE_PRIORITY_LABELS, type DocumentCategory, type IssuePriority, type ReportType } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { getErrorMessage, isUnclassifiedServerError, PublicError } from "@/lib/errors/public";
import { useOptionalAdminPortalLens } from "@/components/admin/workspace/admin-portal-lens";
import { isShowcaseDashboard, type ClientDashboardType } from "@/lib/portal/dashboard-type";
import { addProjectMediaBatch } from "@/lib/actions/project-media";
import {
  PROJECT_MEDIA_ACCEPT,
  PROJECT_MEDIA_MIME_TYPES,
  resolveProjectMediaMime,
  titleFromFileName,
  validateProjectMediaFile,
} from "@/lib/project-media";
import { buildStoragePath, uploadFileToStorage } from "@/lib/supabase/storage";
import { STORAGE_BUCKETS } from "@/lib/types";

/** Videos (incl. GIF) go to the video strip; everything else is a photo. */
function mediaTypeOf(file: File): "photo" | "video" {
  return PROJECT_MEDIA_MIME_TYPES.video.includes(resolveProjectMediaMime(file)) ? "video" : "photo";
}

const ADMIN_CATEGORIES: {
  id: UploadCategory;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
}[] = [
  { id: "matterport", label: "Virtual Tour", icon: Camera, description: "3D scan link" },
  { id: "progress_report", label: "Progress Report", icon: FileText, description: "PDF report" },
  { id: "inspection_report", label: "Inspection Report", icon: FileText, description: "PDF report" },
  { id: "safety_report", label: "Safety Report", icon: FileText, description: "PDF report" },
  { id: "drawings", label: "Drawings", icon: FolderOpen, description: "Plans & drawings" },
  { id: "boqs", label: "BOQ", icon: FolderOpen, description: "Bill of quantities" },
  { id: "contracts", label: "Contracts", icon: FolderOpen, description: "Contract docs" },
  { id: "invoices_doc", label: "Invoice Doc", icon: ReceiptIndianRupee, description: "Invoice PDF" },
  { id: "site_photos", label: "Site Photos", icon: ImageIcon, description: "Photo upload" },
  { id: "timeline_update", label: "Timeline Update", icon: Calendar, description: "Milestone note" },
  { id: "issue", label: "Issue", icon: AlertTriangle, description: "Report a site issue" },
  { id: "other", label: "Other", icon: FolderOpen, description: "General document" },
  { id: "project_media", label: "Photos & videos", icon: ImageIcon, description: "Showcase gallery" },
];

/**
 * Interior and Real Estate portals only use walkthroughs, gallery media and
 * documents, so their upload types are cut to those three.
 */
const SHOWCASE_CATEGORIES: typeof ADMIN_CATEGORIES = [
  { id: "matterport", label: "Virtual Tour", icon: Camera, description: "360° walkthrough link" },
  { id: "project_media", label: "Photos & videos", icon: ImageIcon, description: "Gallery on the client page" },
  { id: "other", label: "Document", icon: FolderOpen, description: "PDF or file for the client" },
];

/** Rethrows a server-side rejection client-side so its message reaches the error banner. */
function unwrapUploadResult(result: UploadResult): UploadResult {
  if (result.error) throw new PublicError(result.error);
  return result;
}

const PORTAL_CATEGORIES = ADMIN_CATEGORIES.filter(
  (c) => c.id !== "invoices_doc" && c.id !== "matterport" && c.id !== "project_media"
);

type UploadWizardProps = {
  /** Lock wizard to one project (client portal project upload). */
  lockedProjectId?: string;
  lockedProjectName?: string;
  /** Where to send users after success (defaults to admin project page). */
  projectHref?: string;
  mode?: "admin" | "portal";
  /** Super Admin / Admin only — show virtual tour category in admin upload center. */
  canUploadMatterport?: boolean;
};

export function UploadWizard({
  lockedProjectId,
  lockedProjectName,
  projectHref,
  mode = "admin",
  canUploadMatterport = false,
}: UploadWizardProps = {}) {
  const searchParams = useSearchParams();
  const initialType = searchParams.get("type");
  const adminWs = useOptionalAdminWorkspace();
  const portalWs = useOptionalPortalWorkspace();

  if (mode === "admin" && !lockedProjectId && !adminWs) {
    throw new Error("UploadWizard requires AdminWorkspaceProvider");
  }

  const client = adminWs?.client ?? null;
  const resolvedProject =
    (lockedProjectId
      ? adminWs?.project?.id === lockedProjectId
        ? adminWs.project
        : portalWs?.project?.id === lockedProjectId
          ? portalWs.project
          : portalWs?.projects.find((p) => p.id === lockedProjectId) ?? null
      : adminWs?.project ?? portalWs?.project) ?? null;
  const project = useMemo(
    () =>
      resolvedProject ??
      (lockedProjectId && lockedProjectName
        ? ({ id: lockedProjectId, name: lockedProjectName } as NonNullable<typeof resolvedProject>)
        : null),
    [resolvedProject, lockedProjectId, lockedProjectName]
  );
  const lensCtx = useOptionalAdminPortalLens();
  const lens = lensCtx?.lens ?? "all";
  // In a portal lens, only that portal's clients are offered.
  const clients = (adminWs?.clients ?? []).filter(
    (c) => lens === "all" || (c.dashboard_type ?? "construction") === lens
  );
  // Portal of the upload target decides which upload types make sense.
  const portal: ClientDashboardType | null =
    mode === "portal"
      ? (portalWs?.dashboardType ?? null)
      : client
        ? ((client.dashboard_type as ClientDashboardType | null | undefined) ?? "construction")
        : lens === "all"
          ? null
          : lens;
  const showcase = isShowcaseDashboard(portal);
  const clientProjects = adminWs?.clientProjects ?? portalWs?.projects ?? [];
  const buildings = adminWs?.buildings ?? portalWs?.buildings ?? [];
  const floors = adminWs?.floors ?? portalWs?.floors ?? [];
  const scope =
    adminWs?.scope ??
    portalWs?.scope ?? {
      clientId: null,
      projectId: lockedProjectId ?? null,
      building: "all" as const,
      floor: "all" as const,
      buildingId: null,
      floorId: null,
    };
  const setClientId = adminWs?.setClientId ?? (() => undefined);
  const setProjectId = adminWs?.setProjectId ?? portalWs?.setProjectId ?? (() => undefined);
  const setBuilding = adminWs?.setBuilding ?? portalWs?.setBuilding ?? (() => undefined);
  const setFloor = adminWs?.setFloor ?? portalWs?.setFloor ?? (() => undefined);
  const hydrated = adminWs?.hydrated ?? portalWs?.hydrated ?? true;

  const categories = useMemo(() => {
    let base =
      mode === "portal"
        ? showcase
          ? PORTAL_CATEGORIES.filter((c) => c.id === "other").map((c) => ({ ...c, label: "Document" }))
          : PORTAL_CATEGORIES
        : showcase
          ? SHOWCASE_CATEGORIES
          : ADMIN_CATEGORIES.filter((c) => c.id !== "project_media");
    if (!canUploadMatterport) base = base.filter((c) => c.id !== "matterport");
    return base;
  }, [mode, canUploadMatterport, showcase]);

  const isLocked = Boolean(lockedProjectId);

  const [step, setStep] = useState<UploadWizardStep>(() =>
    isLocked || (client && project) ? "category" : "workspace"
  );
  const [category, setCategory] = useState<UploadCategory>(() => {
    const resolved = resolveUploadCategoryFromParam(initialType);
    if (resolved === "matterport" && !canUploadMatterport) {
      return "progress_report";
    }
    return resolved;
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const [tourName, setTourName] = useState("");
  const [matterportUrl, setMatterportUrl] = useState("");
  const [captureDate, setCaptureDate] = useState("");
  const [engineer, setEngineer] = useState("");
  const [progressNote, setProgressNote] = useState("");
  const [progressPercent, setProgressPercent] = useState("");
  const [title, setTitle] = useState("");
  const [eventDate, setEventDate] = useState(new Date().toISOString().split("T")[0]);
  const [issuePriority, setIssuePriority] = useState<IssuePriority>("medium");
  const [issueLocation, setIssueLocation] = useState("");
  const [invoiceAmount, setInvoiceAmount] = useState("");

  const projectId = lockedProjectId ?? scope.projectId ?? "";

  // Switching to a client in another portal drops a type that portal doesn't offer.
  useEffect(() => {
    if (categories.length > 0 && !categories.some((c) => c.id === category)) {
      setCategory(categories[0].id);
    }
  }, [categories, category]);
  const building = scope.building !== "all" ? scope.building : "";
  const floor = scope.floor !== "all" ? scope.floor : "";
  const automation = useMemo(() => getAutomationPreview(category), [category]);
  const stepIndex = WIZARD_STEPS.findIndex((s) => s.id === step);

  const resetForm = useCallback(() => {
    setFiles([]);
    if (fileRef.current) fileRef.current.value = "";
    setTourName("");
    setMatterportUrl("");
    setCaptureDate("");
    setEngineer("");
    setProgressNote("");
    setProgressPercent("");
    setTitle("");
    setIssuePriority("medium");
    setIssueLocation("");
    setInvoiceAmount("");
    setError(null);
    setResult(null);
    setStep(isLocked || (client && project) ? "category" : "workspace");
  }, [client, project, isLocked]);

  function validateDetails(): string | null {
    if (!projectId) return "Choose a client and project before uploading.";
    if (categoryNeedsMatterportUrl(category)) {
      if (!tourName.trim()) return "Tour name is required.";
      if (!isValidMatterportUrl(matterportUrl)) return "Enter a valid 360° tour share URL.";
    }
    if (categoryIsTimelineOnly(category) && !title.trim()) {
      return "Milestone title is required.";
    }
    if (categoryIsTimelineOnly(category) && progressPercent.trim()) {
      const value = Number(progressPercent);
      if (!Number.isFinite(value) || value < 0 || value > 100) {
        return "Overall progress must be between 0 and 100.";
      }
    }
    if (categoryIsIssue(category) && !title.trim()) {
      return "Issue title is required.";
    }
    if (categoryIsInvoice(category) && invoiceAmount.trim()) {
      const amount = Number(invoiceAmount);
      if (!Number.isFinite(amount) || amount < 0 || !/^\d+(\.\d{1,2})?$/.test(invoiceAmount.trim())) {
        return "Enter a valid invoice amount.";
      }
    }
    if (categoryNeedsFile(category)) {
      if (files.length === 0) return "Select at least one file.";
      if (REPORT_TYPE_CATEGORIES.has(category)) {
        const err = validateReportFile(files[0]);
        if (err) return err;
      } else if (category in DOC_CATEGORY_MAP || categoryIsInvoice(category)) {
        const err = validateDocumentFile(files[0]);
        if (err) return err;
      } else if (categoryIsIssue(category)) {
        const err = validateIssueImageFiles(files);
        if (err) return err;
      } else if (category === "project_media") {
        for (const file of files) {
          const err = validateProjectMediaFile(file, mediaTypeOf(file));
          if (err) return err;
        }
      }
    }
    return null;
  }

  async function handleSubmit() {
    const validationError = validateDetails();
    if (validationError) {
      setError(validationError);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const uploadResult = await executeUpload();
      setResult(uploadResult);
      setStep("success");
    } catch (err) {
      // Upload often succeeds; a follow-up page refresh can still throw opaque RSC errors.
      if (isUnclassifiedServerError(err)) {
        setResult({});
        setStep("success");
      } else {
        setError(getErrorMessage(err, "Upload failed"));
      }
    }

    setLoading(false);
  }

  async function executeUpload(): Promise<UploadResult> {
    const spatialMeta = {
      building: building || undefined,
      floor: floor || undefined,
    };
    const scopeMeta = {
      ...spatialMeta,
      engineer: engineer || undefined,
    };

    if (category === "matterport") {
      return unwrapUploadResult(await uploadMatterportWithAutomation({
        project_id: projectId,
        name: tourName,
        matterport_url: matterportUrl,
        capture_date: captureDate || undefined,
        ...scopeMeta,
        progress_note: progressNote || undefined,
      }));
    }

    if (category === "timeline_update") {
      return unwrapUploadResult(await uploadTimelineUpdateWithAutomation({
        project_id: projectId,
        title,
        event_date: eventDate,
        progress_note: progressNote || undefined,
        progress_percent: progressPercent.trim() ? Number(progressPercent) : undefined,
        ...scopeMeta,
      }));
    }

    if (REPORT_TYPE_CATEGORIES.has(category)) {
      const file = files[0];
      const upload = await uploadReportFile(projectId, file);
      return unwrapUploadResult(await uploadReportWithAutomation({
        project_id: projectId,
        title: title || file.name,
        report_type: category as ReportType,
        report_date: eventDate,
        storage_path: upload.path,
        file_name: upload.fileName,
        file_size: upload.fileSize,
        mime_type: upload.mimeType,
        description: progressNote || undefined,
        ...spatialMeta,
      }));
    }

    if (category === "site_photos") {
      const photoTitle = title || `Site photos — ${eventDate}`;
      const { eventId } = unwrapUploadResult(await uploadTimelineUpdateWithAutomation({
        project_id: projectId,
        title: photoTitle,
        event_date: eventDate,
        progress_note:
          progressNote ||
          `${files.length} site photo${files.length === 1 ? "" : "s"} uploaded via Upload Center.`,
        skipClientNotify: true,
        ...scopeMeta,
      }));

      const photos = await Promise.all(
        files.map(async (file) => {
          const upload = await uploadTimelinePhotoFile(projectId, eventId!, file);
          return {
            storage_path: upload.path,
            file_name: upload.fileName,
            caption: title || file.name,
          };
        })
      );

      return unwrapUploadResult(await attachSitePhotosWithAutomation({
        project_id: projectId,
        event_id: eventId!,
        title: photoTitle,
        photos,
        building: scopeMeta.building,
        floor: scopeMeta.floor,
      }));
    }

    if (categoryIsIssue(category)) {
      const upload = unwrapUploadResult(await uploadIssueWithAutomation({
        project_id: projectId,
        title,
        description: progressNote || undefined,
        priority: issuePriority,
        location: issueLocation || undefined,
        event_date: eventDate,
        ...spatialMeta,
      }));

      if (upload.issueId) {
        await attachIssueImages(projectId, upload.issueId, files);
      }

      return upload;
    }

    if (categoryIsInvoice(category)) {
      const file = files[0];
      const clientId = scope.clientId;
      if (!clientId) throw new PublicError("Choose a client before uploading an invoice.");

      const invoiceNumber =
        title.trim() || file.name.replace(/\.[^.]+$/, "") || `INV-${Date.now()}`;
      const amount = invoiceAmount.trim() ? Number(invoiceAmount) : 0;

      const begun = await beginInvoiceUploadWithAutomation({
        project_id: projectId,
        client_id: clientId,
        invoice_number: invoiceNumber,
        amount,
        description: progressNote || undefined,
      });
      if ("error" in begun) throw new PublicError(begun.error);
      const { invoiceId } = begun;

      const upload = await uploadInvoiceFile(clientId, invoiceId, file);
      return unwrapUploadResult(await finalizeInvoiceUploadWithAutomation({
        invoice_id: invoiceId,
        project_id: projectId,
        invoice_number: invoiceNumber,
        storage_path: upload.path,
        description: progressNote || undefined,
        event_date: eventDate,
      }));
    }

    if (category === "project_media") {
      const uploaded: Parameters<typeof addProjectMediaBatch>[0]["items"] = [];
      for (const file of files) {
        const mime = resolveProjectMediaMime(file);
        const upload = await uploadFileToStorage(
          STORAGE_BUCKETS.PROJECT_MEDIA,
          buildStoragePath(projectId, file.name),
          file,
          { contentType: mime, timeoutMs: 120_000 }
        );
        uploaded.push({
          project_id: projectId,
          media_type: mediaTypeOf(file),
          title: titleFromFileName(file.name),
          storage_path: upload.path,
          file_name: upload.fileName,
          mime_type: upload.mimeType,
          file_size: upload.fileSize,
        });
      }
      // The batch action expects one media type per call.
      const errors: string[] = [];
      for (const type of ["photo", "video"] as const) {
        const items = uploaded.filter((u) => u.media_type === type);
        for (let i = 0; i < items.length; i += 5) {
          const res = await addProjectMediaBatch({ items: items.slice(i, i + 5) });
          errors.push(...res.errors);
        }
      }
      if (errors.length > 0) throw new PublicError(errors.join(" "));
      return {};
    }

    if (category in DOC_CATEGORY_MAP) {
      const file = files[0];
      const docCat = (DOC_CATEGORY_MAP[category] ?? "other") as DocumentCategory;
      const upload = await uploadDocumentFile(projectId, file);
      return unwrapUploadResult(await uploadDocumentWithAutomation({
        project_id: projectId,
        name: title || file.name,
        category: docCat,
        storage_path: upload.path,
        file_name: upload.fileName,
        file_size: upload.fileSize,
        mime_type: upload.mimeType,
        description: progressNote || undefined,
        event_date: eventDate,
        ...spatialMeta,
      }));
    }

    throw new PublicError("Unsupported upload category.");
  }

  function handleFilePick(selected: FileList | null) {
    if (!selected || selected.length === 0) {
      setFiles([]);
      return;
    }

    const next =
      category === "site_photos" || categoryIsIssue(category) || category === "project_media"
        ? [...files, ...Array.from(selected)]
        : [selected[0]];

    if (REPORT_TYPE_CATEGORIES.has(category)) {
      const err = validateReportFile(next[0]);
      if (err) {
        setError(err);
        return;
      }
    } else if (category in DOC_CATEGORY_MAP || categoryIsInvoice(category)) {
      const err = validateDocumentFile(next[0]);
      if (err) {
        setError(err);
        return;
      }
    } else if (categoryIsIssue(category)) {
      const err = validateIssueImageFiles(next);
      if (err) {
        setError(err);
        return;
      }
    } else if (category === "project_media") {
      for (const file of next) {
        const err = validateProjectMediaFile(file, mediaTypeOf(file));
        if (err) {
          setError(err);
          return;
        }
      }
    }

    setError(null);
    setFiles(next);
    if (fileRef.current) fileRef.current.value = "";
    if (!title && next[0]) setTitle(next[0].name.replace(/\.[^.]+$/, "").slice(0, LIMITS.title));
  }

  function goNext() {
    setError(null);
    if (step === "workspace") {
      if (!scope.clientId) {
        setError("Choose a client for this upload.");
        return;
      }
      if (!projectId) {
        setError("Choose a project for this upload.");
        return;
      }
      setStep("category");
      return;
    }
    if (step === "category") {
      setStep("details");
      return;
    }
    if (step === "details") {
      const validationError = validateDetails();
      if (validationError) {
        setError(validationError);
        return;
      }
      setStep("review");
    }
  }

  function goBack() {
    setError(null);
    if (step === "category") {
      if (!isLocked) setStep("workspace");
    } else if (step === "details") setStep("category");
    else if (step === "review") setStep("details");
  }

  if (!hydrated) {
    return <div className="h-96 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />;
  }

  return (
    <div className="space-y-6">
      <nav className="flex flex-wrap items-center gap-2">
        {WIZARD_STEPS.map((s, i) => (
          <div key={s.id} className="flex items-center gap-2">
            <span
              className={cn(
                "flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold",
                i <= stepIndex
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                  : "bg-slate-100 text-slate-400 dark:bg-slate-800"
              )}
            >
              {i < stepIndex || step === "success" ? "✓" : i + 1}
            </span>
            <span
              className={cn(
                "text-sm",
                s.id === step ? "font-semibold text-slate-900 dark:text-white" : "text-slate-500"
              )}
            >
              {s.label}
            </span>
            {i < WIZARD_STEPS.length - 1 && (
              <ChevronRight className="h-4 w-4 text-slate-300" />
            )}
          </div>
        ))}
      </nav>

      <div className="ops-card p-6">
        {step === "workspace" && !isLocked && (
          <WorkspaceStep
            clients={clients}
            client={client}
            project={project}
            clientProjects={clientProjects}
            buildings={buildings}
            floors={floors}
            scope={scope}
            setClientId={setClientId}
            setProjectId={setProjectId}
            setBuilding={setBuilding}
            setFloor={setFloor}
            error={error}
          />
        )}

        {step === "category" && (
          <div className="space-y-3">
            <CategoryStep category={category} onSelect={setCategory} categories={categories} />
            {mode === "admin" && portal === "property" && projectId ? (
              <Link
                href={`/admin/projects/${projectId}?tab=property`}
                className="flex items-center gap-3 rounded-xl border border-brand-accent-dark/40 bg-brand-accent/10 px-4 py-3 text-left transition-colors hover:bg-brand-accent/20"
              >
                <Home className="h-5 w-5 shrink-0 text-brand-accent-dark" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                    Property details
                  </span>
                  <span className="block text-xs text-slate-500">
                    Prices, unit types and floor plans, amenities, location, brochure
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
              </Link>
            ) : null}
          </div>
        )}

        {step === "details" && (
          <DetailsStep
            category={category}
            tourName={tourName}
            setTourName={setTourName}
            matterportUrl={matterportUrl}
            setMatterportUrl={setMatterportUrl}
            captureDate={captureDate}
            setCaptureDate={setCaptureDate}
            engineer={engineer}
            setEngineer={setEngineer}
            progressNote={progressNote}
            setProgressNote={setProgressNote}
            progressPercent={progressPercent}
            setProgressPercent={setProgressPercent}
            title={title}
            setTitle={setTitle}
            eventDate={eventDate}
            setEventDate={setEventDate}
            issuePriority={issuePriority}
            setIssuePriority={setIssuePriority}
            issueLocation={issueLocation}
            setIssueLocation={setIssueLocation}
            invoiceAmount={invoiceAmount}
            setInvoiceAmount={setInvoiceAmount}
            files={files}
            dragOver={dragOver}
            setDragOver={setDragOver}
            fileRef={fileRef}
            onFilePick={handleFilePick}
            client={client}
            project={project}
            building={building}
            floor={floor}
          />
        )}

        {step === "review" && (
          <ReviewStep
            category={category}
            automation={automation}
            title={title || tourName}
            client={client}
            project={project}
            building={building}
            floor={floor}
            fileCount={files.length}
          />
        )}

        {step === "success" && (
          <SuccessStep
            result={result}
            category={category}
            onReset={resetForm}
            projectHref={projectHref ?? (mode === "portal" ? `/dashboard/projects/${projectId}` : `/admin/projects/${projectId}`)}
            categories={categories}
            portalMode={mode === "portal"}
          />
        )}

        {error && step !== "workspace" && (
          <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
            {error}
          </p>
        )}

        {step !== "success" && (
          <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="ghost"
              onClick={goBack}
              disabled={step === "workspace" || (isLocked && step === "category") || loading}
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              Back
            </Button>
            {step === "review" ? (
              <Button
                type="button"
                className="ops-btn-primary h-10 px-6"
                onClick={handleSubmit}
                disabled={loading}
              >
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Upload & Process
              </Button>
            ) : (
              <Button
                type="button"
                className="ops-btn-primary h-10 px-6"
                onClick={goNext}
                disabled={step === "workspace" && !projectId}
              >
                Continue
                <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function WorkspaceStep({
  clients,
  client,
  project,
  clientProjects,
  buildings,
  floors,
  scope,
  setClientId,
  setProjectId,
  setBuilding,
  setFloor,
  error,
}: {
  clients: ReturnType<typeof useAdminWorkspace>["clients"];
  client: ReturnType<typeof useAdminWorkspace>["client"];
  project: ReturnType<typeof useAdminWorkspace>["project"];
  clientProjects: ReturnType<typeof useAdminWorkspace>["clientProjects"];
  buildings: string[];
  floors: string[];
  scope: ReturnType<typeof useAdminWorkspace>["scope"];
  setClientId: (id: string | null) => void;
  setProjectId: (id: string | null) => void;
  setBuilding: (building: string) => void;
  setFloor: (floor: string) => void;
  error: string | null;
}) {
  if (clients.length === 0) {
    return (
      <div className="flex min-h-[260px] flex-col items-center justify-center text-center">
        <AlertCircle className="mb-3 h-10 w-10 text-amber-500" />
        <p className="font-medium text-slate-900 dark:text-white">No clients yet</p>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          Create a client and project first, then come back to upload.
        </p>
        <Button asChild className="mt-4 ops-btn-primary h-9" size="sm">
          <Link href="/admin/clients">Go to Client Manager</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
          Where should this upload go?
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Pick the client and project. Everything you upload will be saved there.
        </p>
      </div>

      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="upload-client">1. Client</Label>
          <Select
            value={scope.clientId ?? undefined}
            onValueChange={(v) => setClientId(v || null)}
          >
            <SelectTrigger id="upload-client" className="h-11">
              <SelectValue placeholder="Select a client organization" />
            </SelectTrigger>
            <SelectContent>
              {clients.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.company_name || c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="upload-project">2. Project</Label>
          <Select
            value={scope.projectId ?? undefined}
            onValueChange={(v) => setProjectId(v || null)}
            disabled={!scope.clientId || clientProjects.length === 0}
          >
            <SelectTrigger id="upload-project" className="h-11">
              <SelectValue
                placeholder={
                  !scope.clientId
                    ? "Select a client first"
                    : clientProjects.length === 0
                      ? "No projects for this client"
                      : "Select a project"
                }
              />
            </SelectTrigger>
            <SelectContent>
              {clientProjects.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {scope.clientId && clientProjects.length === 0 && (
            <p className="text-xs text-slate-500">
              This client has no projects.{" "}
              <Link href="/admin/projects" className="font-medium underline underline-offset-2">
                Create a project
              </Link>
            </p>
          )}
        </div>

        {scope.projectId && (buildings.length > 0 || floors.length > 0) && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="upload-building">Building (optional)</Label>
              <Select value={scope.building} onValueChange={setBuilding}>
                <SelectTrigger id="upload-building" className="h-11">
                  <SelectValue placeholder="All buildings" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All buildings</SelectItem>
                  {buildings.map((b) => (
                    <SelectItem key={b} value={b}>
                      {b}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="upload-floor">Floor (optional)</Label>
              <Select
                value={scope.floor}
                onValueChange={setFloor}
                disabled={scope.building === "all" || floors.length === 0}
              >
                <SelectTrigger id="upload-floor" className="h-11">
                  <SelectValue placeholder="All floors" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All floors</SelectItem>
                  {floors.map((f) => (
                    <SelectItem key={f} value={f}>
                      {f}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
      </div>

      {client && project && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
            Ready to continue
          </p>
          <p className="mt-1 text-sm font-medium text-slate-900 dark:text-white">
            {client.company_name || client.name}
            <span className="mx-1.5 text-slate-400">→</span>
            {project.name}
            {scope.building !== "all" && (
              <span className="text-slate-500">
                {" "}
                · {scope.building}
                {scope.floor !== "all" ? ` · ${scope.floor}` : ""}
              </span>
            )}
          </p>
        </div>
      )}

      {error && <p className="text-sm text-rose-600">{error}</p>}
    </div>
  );
}

function CategoryStep({
  category,
  onSelect,
  categories,
}: {
  category: UploadCategory;
  onSelect: (c: UploadCategory) => void;
  categories: typeof ADMIN_CATEGORIES;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {categories.map((cat) => (
        <button
          key={cat.id}
          type="button"
          onClick={() => onSelect(cat.id)}
          className={cn(
            "flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors",
            category === cat.id
              ? "border-slate-900 bg-slate-50 dark:border-white dark:bg-slate-800/60"
              : "border-slate-200 hover:border-slate-300 dark:border-slate-700"
          )}
        >
          <div
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
              category === cat.id
                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                : "bg-slate-100 text-slate-500 dark:bg-slate-800"
            )}
          >
            <cat.icon className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-white">{cat.label}</p>
            <p className="text-xs text-slate-500">{cat.description}</p>
          </div>
        </button>
      ))}
    </div>
  );
}

function DetailsStep(props: {
  category: UploadCategory;
  tourName: string;
  setTourName: (v: string) => void;
  matterportUrl: string;
  setMatterportUrl: (v: string) => void;
  captureDate: string;
  setCaptureDate: (v: string) => void;
  engineer: string;
  setEngineer: (v: string) => void;
  progressNote: string;
  setProgressNote: (v: string) => void;
  progressPercent: string;
  setProgressPercent: (v: string) => void;
  title: string;
  setTitle: (v: string) => void;
  eventDate: string;
  setEventDate: (v: string) => void;
  issuePriority: IssuePriority;
  setIssuePriority: (v: IssuePriority) => void;
  issueLocation: string;
  setIssueLocation: (v: string) => void;
  invoiceAmount: string;
  setInvoiceAmount: (v: string) => void;
  files: File[];
  dragOver: boolean;
  setDragOver: (v: boolean) => void;
  fileRef: React.RefObject<HTMLInputElement | null>;
  onFilePick: (files: FileList | null) => void;
  client: ReturnType<typeof useAdminWorkspace>["client"];
  project: ReturnType<typeof useAdminWorkspace>["project"];
  building: string;
  floor: string;
}) {
  const {
    category,
    tourName,
    setTourName,
    matterportUrl,
    setMatterportUrl,
    captureDate,
    setCaptureDate,
    engineer,
    setEngineer,
    progressNote,
    setProgressNote,
    progressPercent,
    setProgressPercent,
    title,
    setTitle,
    eventDate,
    setEventDate,
    issuePriority,
    setIssuePriority,
    issueLocation,
    setIssueLocation,
    invoiceAmount,
    setInvoiceAmount,
    files,
    dragOver,
    setDragOver,
    fileRef,
    onFilePick,
    client,
    project,
    building,
    floor,
  } = props;

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/40">
        <p className="text-xs font-medium text-slate-500">Uploading to</p>
        <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
          {client?.company_name || client?.name} → {project?.name}
          {building && ` → ${building}`}
          {floor && ` → ${floor}`}
        </p>
      </div>

      {category === "matterport" && (
        <>
          <Field label="Tour name" required>
            <Input value={tourName} onChange={(e) => setTourName(e.target.value)} required placeholder="Level 8 — June Capture" />
          </Field>
          <Field label="Tour share URL" required>
            <Input value={matterportUrl} onChange={(e) => setMatterportUrl(e.target.value)} required placeholder="BuildView Engine or Matterport link, or the iframe code" />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Capture date">
              <Input type="date" value={captureDate} onChange={(e) => setCaptureDate(e.target.value)} />
            </Field>
            <Field label="Engineer">
              <Input value={engineer} onChange={(e) => setEngineer(e.target.value)} placeholder="Site engineer" />
            </Field>
          </div>
          <Field label="Progress note">
            <Textarea value={progressNote} onChange={(e) => setProgressNote(e.target.value)} rows={2} />
          </Field>
        </>
      )}

      {category === "timeline_update" && (
        <>
          <Field label="Milestone title" required>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
          </Field>
          <Field label="Event date" required>
            <Input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} required />
          </Field>
          <Field label="Overall progress (%)">
            <Input
              type="number"
              min="0"
              max="100"
              value={progressPercent}
              onChange={(e) => setProgressPercent(e.target.value)}
              placeholder="e.g. 30"
            />
          </Field>
          <Field label="Engineer notes">
            <Textarea value={progressNote} onChange={(e) => setProgressNote(e.target.value)} rows={3} />
          </Field>
        </>
      )}

      {categoryIsIssue(category) && (
        <>
          <Field label="Issue title" required>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Priority" required>
              <Select value={issuePriority} onValueChange={(v) => setIssuePriority(v as IssuePriority)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(ISSUE_PRIORITY_LABELS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Location">
              <Input value={issueLocation} onChange={(e) => setIssueLocation(e.target.value)} placeholder="Level 8 — East wing" />
            </Field>
          </div>
          <Field label="Description">
            <Textarea value={progressNote} onChange={(e) => setProgressNote(e.target.value)} rows={3} />
          </Field>
        </>
      )}

      {categoryNeedsFile(category) && (
        <>
          {!categoryIsIssue(category) && (
            <Field label={categoryIsInvoice(category) ? "Invoice number" : "Title"}>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={categoryIsInvoice(category) ? "INV-2026-001" : "Document title"}
              />
            </Field>
          )}
          {categoryIsInvoice(category) && (
            <Field label="Amount (optional)">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={invoiceAmount}
                onChange={(e) => setInvoiceAmount(e.target.value)}
                placeholder="0.00"
              />
            </Field>
          )}
          {!categoryIsIssue(category) && (
            <Field label="Date">
              <Input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
            </Field>
          )}
          <FileDropZone
            category={category}
            files={files}
            dragOver={dragOver}
            setDragOver={setDragOver}
            fileRef={fileRef}
            onFilePick={onFilePick}
          />
          {!categoryIsIssue(category) && (
            <Field label="Notes">
              <Textarea value={progressNote} onChange={(e) => setProgressNote(e.target.value)} rows={2} />
            </Field>
          )}
        </>
      )}
    </div>
  );
}

function FileDropZone({
  category,
  files,
  dragOver,
  setDragOver,
  fileRef,
  onFilePick,
}: {
  category: UploadCategory;
  files: File[];
  dragOver: boolean;
  setDragOver: (v: boolean) => void;
  fileRef: React.RefObject<HTMLInputElement | null>;
  onFilePick: (files: FileList | null) => void;
}) {
  const multi =
    category === "site_photos" || categoryIsIssue(category) || category === "project_media";

  return (
    <div
      className={cn(
        "ops-upload-zone flex min-h-[160px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-colors",
        dragOver && "border-brand-accent bg-brand-accent/5"
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        onFilePick(e.dataTransfer.files);
      }}
      onClick={() => fileRef.current?.click()}
    >
      <input
        ref={fileRef}
        type="file"
        className="hidden"
        multiple={multi}
        accept={
          REPORT_TYPE_CATEGORIES.has(category)
            ? "application/pdf"
            : category === "project_media"
              ? `${PROJECT_MEDIA_ACCEPT.photo},${PROJECT_MEDIA_ACCEPT.video}`
              : undefined
        }
        onChange={(e) => onFilePick(e.target.files)}
      />
      <Upload className="mb-2 h-8 w-8 text-slate-300" />
      {files.length > 0 ? (
        <div className="space-y-1">
          {files.map((f) => (
            <p key={f.name} className="text-sm font-medium text-slate-900 dark:text-white">
              {f.name}
            </p>
          ))}
        </div>
      ) : (
        <>
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Drag & drop or click to browse
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {REPORT_TYPE_CATEGORIES.has(category)
              ? "PDF only"
              : multi
                ? "Multiple images supported"
                : "PDF, images, or documents"}
          </p>
        </>
      )}
    </div>
  );
}

function ReviewStep({
  category,
  automation,
  title,
  client,
  project,
  building,
  floor,
  fileCount,
}: {
  category: UploadCategory;
  automation: ReturnType<typeof getAutomationPreview>;
  title: string;
  client: ReturnType<typeof useAdminWorkspace>["client"];
  project: ReturnType<typeof useAdminWorkspace>["project"];
  building: string;
  floor: string;
  fileCount: number;
}) {
  const catLabel = ADMIN_CATEGORIES.find((c) => c.id === category)?.label ?? category;

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 px-4 py-3 dark:border-emerald-900 dark:bg-emerald-950/20">
        <Sparkles className="mt-0.5 h-5 w-5 text-emerald-600" />
        <div>
          <p className="font-medium text-slate-900 dark:text-white">Ready to process</p>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {catLabel}
            {title ? ` — ${title}` : ""}
            {fileCount > 0 ? ` · ${fileCount} file${fileCount === 1 ? "" : "s"}` : ""}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {client?.company_name || client?.name} → {project?.name}
            {building && ` → ${building}`}
            {floor && ` → ${floor}`}
          </p>
        </div>
      </div>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
          Automations that will run
        </p>
        <ul className="space-y-2 text-sm">
          <AutomationRow active={automation.timeline} label="Create timeline entry" />
          <AutomationRow active={automation.activity} label="Write activity log" />
          <AutomationRow active={automation.clientNotify} label="Notify client users" />
          <AutomationRow active={automation.adminNotify} label="Alert admins (high/critical issues)" />
        </ul>
      </div>
    </div>
  );
}

function AutomationRow({ active, label }: { active: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2">
      <CheckCircle2
        className={cn("h-4 w-4", active ? "text-emerald-500" : "text-slate-300")}
      />
      <span className={active ? "text-slate-700 dark:text-slate-300" : "text-slate-400"}>
        {label}
      </span>
    </li>
  );
}

function SuccessStep({
  result,
  category,
  onReset,
  projectHref,
  categories,
  portalMode,
}: {
  result: UploadResult | null;
  category: UploadCategory;
  onReset: () => void;
  projectHref: string;
  categories: typeof ADMIN_CATEGORIES;
  portalMode?: boolean;
}) {
  return (
    <div className="space-y-5 text-center">
      <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
      <div>
        <p className="text-lg font-semibold text-slate-900 dark:text-white">Upload complete</p>
        <p className="mt-1 text-sm text-slate-500">
          Timeline, activity log, and notifications were processed automatically.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {result?.tourId && !portalMode && (
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/tours">View tours</Link>
          </Button>
        )}
        {result?.reportId && !portalMode && (
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/reports">View reports</Link>
          </Button>
        )}
        {result?.documentId && !portalMode && (
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/documents">View documents</Link>
          </Button>
        )}
        {result?.invoiceId && !portalMode && (
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/invoices">View invoices</Link>
          </Button>
        )}
        {result?.eventId && !portalMode && (
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/timeline">View timeline</Link>
          </Button>
        )}
        {result?.issueId && !portalMode && (
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/issues">View issues</Link>
          </Button>
        )}
        <Button variant="outline" size="sm" asChild>
          <Link href={projectHref}>
            Project workspace
          </Link>
        </Button>
      </div>
      <Button type="button" className="ops-btn-primary" onClick={onReset}>
        Upload another {categories.find((c) => c.id === category)?.label.toLowerCase()}
      </Button>
    </div>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-slate-600 dark:text-slate-400">
        {label}
        {required && <span className="text-rose-500"> *</span>}
      </Label>
      {children}
    </div>
  );
}
