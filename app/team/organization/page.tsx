"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { useSelectedOrg, useShellAccessToken, useIsOrgAdminOrAbove, useShellLoading } from "@/components/shell/AppShell";
import { useStaffPermissions } from "@/components/shell/useStaffPermissions";
import { useToast } from "@/components/shell/ToastContext";
import { updateOrganization, listChapters, requestPublicAssetUpload, type ChapterRow } from "@/lib/platformFunctions";
import { ChaptersPanel } from "@/components/team/ChaptersPanel";
import { isDisplayableLogo } from "@/lib/orgLogo";
import { LoadingButton } from "@/components/ui/LoadingButton";
import { Card } from "@/components/ui/Card";
import { OrganizationSkeleton } from "@/components/ui/skeletons";

interface Profile {
  name: string;
  about: string;
  brandColor: string;
  logoUrl: string;
}

const MAX_LOGO_BYTES = 512 * 1024;

export default function OrganizationPage() {
  const organizationId = useSelectedOrg();
  const accessToken = useShellAccessToken();
  const isOrgAdminOrAbove = useIsOrgAdminOrAbove();
  const perms = useStaffPermissions();
  const shellLoading = useShellLoading();
  const { showToast } = useToast();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [chapters, setChapters] = useState<ChapterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);

  const canAccess = Boolean(perms.canViewOrganization || perms.canManageTeam || isOrgAdminOrAbove || perms.isChapterScoped);

  const isSaving9Host =
    typeof window !== "undefined" &&
    (window.location.hostname.startsWith("saving9.") || window.location.hostname.includes("saving9"));
  const isSaving9Demo = organizationId === "org-saving9" || (!organizationId && isSaving9Host);

  const fetchAll = useCallback(async () => {
    if (isSaving9Demo) {
      setProfile({
        name: "Saving 9",
        about: "Saving 9 is an emergency response non-profit empowering rural and peri-urban communities in Pakistan with community-first pre-hospital care and ambulance dispatch.",
        brandColor: "#0B1F3D",
        logoUrl: "/assets/saving9-logo-cropped.png",
      });
      setChapters([
        { id: "chap-pind-begwal", name: "Pind Begwal Hub", city: "Islamabad Rural", status: "active" },
        { id: "chap-tumair", name: "Tumair Hub", city: "Islamabad Rural", status: "active" },
        { id: "chap-jheeng", name: "Jheeng Hub", city: "Islamabad Rural", status: "active" },
      ]);
      return;
    }
    if (!organizationId) return;
    const supabase = getBrowserSupabaseClient();
    try {
      const [orgRes, chaptersRes] = await Promise.all([
        supabase.from("organizations")
          .select("name, about, brand_color, logo_url").eq("id", organizationId).single(),
        accessToken
          ? listChapters({ organizationId }, accessToken).catch(() => ({ chapters: [] }))
          : Promise.resolve({ chapters: [] }),
      ]);
      const org = orgRes.data;
      setProfile({
        name: (org?.name as string) ?? "",
        about: (org?.about as string) ?? "",
        brandColor: (org?.brand_color as string) ?? "",
        logoUrl: (org?.logo_url as string) ?? "",
      });
      setChapters(chaptersRes.chapters);
    } catch {
      setProfile({ name: "", about: "", brandColor: "", logoUrl: "" });
      setChapters([]);
    }
  }, [organizationId, accessToken, isSaving9Demo]);

  const load = useCallback(async () => {
    if (isSaving9Demo && !shellLoading) {
      setLoading(true);
      await fetchAll();
      setLoading(false);
      return;
    }
    if (!organizationId || shellLoading || !canAccess) {
      setLoading(false);
      return;
    }
    if (!accessToken) {
      return;
    }
    setLoading(true);
    try {
      await fetchAll();
    } finally {
      setLoading(false);
    }
  }, [isSaving9Demo, shellLoading, organizationId, canAccess, accessToken, fetchAll]);

  useEffect(() => { load(); }, [load]);

  async function pickLogo(file: File | undefined) {
    if (!file || !profile || !organizationId || !perms.canManageOrgProfile || !accessToken) return;
    if (!file.type.startsWith("image/")) {
      showToast("Please choose an image file.", "error");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      showToast("Logo must be 512 KB or smaller.", "error");
      return;
    }
    setLogoUploading(true);
    try {
      let uploadedUrl: string;
      try {
        const { uploadUrl, publicUrl } = await requestPublicAssetUpload(
          { domain: "logo", contentType: file.type },
          accessToken,
        );
        const res = await fetch(uploadUrl, {
          method: "PUT",
          body: file,
          headers: { "Content-Type": file.type },
        });
        if (!res.ok) {
          throw new Error("Failed to upload image file to storage.");
        }
        uploadedUrl = publicUrl;
      } catch (directError) {
        const fallbackRes = await fetch("/api/uploads/logo", {
          method: "POST",
          headers: {
            "Content-Type": file.type,
            Authorization: `Bearer ${accessToken}`,
          },
          body: file,
        });
        const payload = await fallbackRes.json().catch(() => ({}));
        if (!fallbackRes.ok || typeof payload.publicUrl !== "string") {
          if (typeof payload.error === "string" && payload.error) {
            throw new Error(payload.error);
          }
          throw directError instanceof Error ? directError : new Error("Logo upload failed.");
        }
        uploadedUrl = payload.publicUrl;
      }
      setProfile({ ...profile, logoUrl: uploadedUrl });
    } catch (err) {
      showToast(err instanceof Error ? `Logo upload failed: ${err.message}` : "Logo upload failed.", "error");
    } finally {
      setLogoUploading(false);
    }
  }

  async function saveProfile() {
    if (!organizationId || !accessToken || !profile || !perms.canManageOrgProfile) return;
    setSaving(true);
    try {
      await updateOrganization({
        organizationId,
        name: profile.name.trim(),
        about: profile.about.trim() || null,
        brandColor: profile.brandColor.trim() || null,
        logoUrl: isDisplayableLogo(profile.logoUrl) ? profile.logoUrl.trim() : null,
      }, accessToken);
      showToast("Organization profile saved.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save profile.", "error");
    } finally { setSaving(false); }
  }

  if (shellLoading) return <OrganizationSkeleton />;
  if (!organizationId && !isSaving9Demo) return <div className="panel p-8 text-center"><p className="text-[var(--ink-2)] font-medium">Select an organization.</p></div>;
  if (!canAccess && !isSaving9Demo) return <div className="panel p-8 text-center"><p className="text-[var(--ink-2)] font-medium">You need organization or chapter admin access to view this page.</p></div>;
  if (loading || !profile) return <OrganizationSkeleton />;

  return (
    <div className="flex flex-col gap-6">
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">Organization</h1>
        </div>
      </div>

      <Card>
        <div className="flex items-center justify-between gap-3" style={{ marginBottom: ".75rem" }}>
          <h2 className="panel-title" style={{ margin: 0 }}>Profile</h2>
        </div>
        <div className="grid-2col">
          <div className="form-group">
            <label className="form-label" htmlFor="org-name">Organization name</label>
            <input id="org-name" className="form-input" value={profile.name}
              disabled={!perms.canManageOrgProfile || saving}
              onChange={(e) => setProfile({ ...profile, name: e.target.value })} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="org-brand">Brand color</label>
            <input id="org-brand" className="form-input" placeholder="#1A73E8" value={profile.brandColor}
              disabled={!perms.canManageOrgProfile || saving}
              onChange={(e) => setProfile({ ...profile, brandColor: e.target.value })} />
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="org-about">Description</label>
          <textarea id="org-about" className="form-textarea" rows={3} value={profile.about}
            disabled={!perms.canManageOrgProfile || saving}
            onChange={(e) => setProfile({ ...profile, about: e.target.value })} />
        </div>
        <div className="form-group">
          <label className="form-label">Logo</label>
          <div className="flex items-center gap-3 flex-wrap">
            {isDisplayableLogo(profile.logoUrl) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.logoUrl}
                alt="Organization logo"
                className="rounded-md border border-[var(--line)] bg-white object-contain"
                style={{ width: 56, height: 56 }}
              />
            ) : (
              <div
                className="rounded-md border border-dashed border-[var(--line)] bg-[var(--bg-page)] flex items-center justify-center text-[10px] text-[var(--ink-3)]"
                style={{ width: 56, height: 56 }}
              >
                No logo
              </div>
            )}
            {perms.canManageOrgProfile && (
              <>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  className="hidden"
                  onChange={(e) => { pickLogo(e.target.files?.[0]); e.target.value = ""; }}
                />
                <LoadingButton className="btn btn-secondary btn-sm" disabled={logoUploading}
                  loading={logoUploading} loadingText="Uploading…"
                  onClick={() => logoInputRef.current?.click()}>
                  {isDisplayableLogo(profile.logoUrl) ? "Replace logo" : "Upload logo"}
                </LoadingButton>
                {isDisplayableLogo(profile.logoUrl) && !logoUploading && (
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => setProfile({ ...profile, logoUrl: "" })}>
                    Remove
                  </button>
                )}
              </>
            )}
          </div>
          <p style={{ fontSize: "var(--text-xs)", color: "var(--ink-2)", marginTop: ".4rem" }}>
            PNG, JPG, WebP or SVG, up to 512 KB. Shown in the sidebar and on the volunteer-facing Youth Republic pages.
          </p>
        </div>
        {perms.canManageOrgProfile && (
          <div className="flex justify-end" style={{ marginTop: ".25rem" }}>
            <LoadingButton className="btn btn-primary btn-sm" disabled={saving} loading={saving} loadingText="Saving…" onClick={saveProfile}>Save profile</LoadingButton>
          </div>
        )}
      </Card>

      <ChaptersPanel
        organizationId={organizationId ?? (isSaving9Demo ? "org-saving9" : "")}
        accessToken={accessToken ?? ""}
        chapters={chapters}
        onChanged={fetchAll}
      />
    </div>
  );
}
