"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useToast } from "@/components/shell/ToastContext";
import { LoadingButton } from "@/components/ui/LoadingButton";
import {
  listChapterTeamMembers,
  requestPublicAssetUpload,
  updateChapter,
  type ChapterRow,
  type ChapterTeamMemberPayload,
  type ChapterTeamMemberRow,
  type YouthRepublicMemberLookupResult,
} from "@/lib/platformFunctions";
import {
  formatSelectedMember,
  MemberAvatar,
  YouthRepublicMemberSearch,
} from "./YouthRepublicMemberSearch";

export interface ChapterRecord {
  id: string;
  name: string;
  city?: string | null;
  status?: string;
  logoUrl?: string | null;
  logo_url?: string | null;
  about?: string | null;
}

export interface EditChapterDrawerProps {
  open: boolean;
  onClose: () => void;
  chapter: ChapterRow | ChapterRecord | null;
  readOnly?: boolean;
  organizationId: string;
  accessToken: string;
  onSuccess?: () => void;
}

interface LocalRosterMember {
  id?: string;
  volunteerCode: string;
  fullName: string;
  email: string | null;
  avatarUrl: string | null;
  designation: string;
  term: string | null;
  status: "active" | "alumni";
}

function getDefaultTerm(): string {
  const currentYear = new Date().getFullYear();
  return `${currentYear}-${currentYear + 1}`;
}

export function EditChapterDrawer({
  open,
  onClose,
  chapter,
  readOnly = false,
  organizationId,
  accessToken,
  onSuccess,
}: EditChapterDrawerProps) {
  const { showToast } = useToast();
  const fileInputId = useId();

  // Profile state
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [about, setAbout] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [logoError, setLogoError] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);

  // Roster state
  const [roster, setRoster] = useState<LocalRosterMember[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<"active" | "alumni">("active");

  // Add Member state
  const [searchQuery, setSearchQuery] = useState("");
  const [verifiedVolunteer, setVerifiedVolunteer] = useState<YouthRepublicMemberLookupResult | null>(null);
  const [designationInput, setDesignationInput] = useState("");
  const [designationError, setDesignationError] = useState<string | null>(null);
  const [termInput, setTermInput] = useState(getDefaultTerm);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Submission state
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && chapter) {
      setName(chapter.name ?? "");
      setCity(chapter.city ?? "");
      setAbout(chapter.about ?? "");
      const existingLogo = chapter.logoUrl ?? (chapter as { logo_url?: string | null }).logo_url ?? "";
      setLogoUrl(existingLogo);
      setLogoError(false);
      setVerifiedVolunteer(null);
      setSearchQuery("");
      setDesignationInput("");
      setDesignationError(null);
      setTermInput(getDefaultTerm());
      setActiveTab("active");

      // Load roster
      setRosterLoading(true);
      listChapterTeamMembers({ chapterId: chapter.id }, accessToken)
        .then((res) => {
          setRoster(
            (res.teamMembers ?? []).map((m: ChapterTeamMemberRow) => ({
              id: m.id,
              volunteerCode: m.volunteerCode,
              fullName: m.fullName,
              email: m.email ?? null,
              avatarUrl: m.avatarUrl ?? null,
              designation: m.designation,
              term: m.term ?? null,
              status: m.status,
            }))
          );
        })
        .catch(() => {
          showToast("Failed to load chapter team members.", "error");
        })
        .finally(() => {
          setRosterLoading(false);
        });
    }
  }, [open, chapter, accessToken, showToast]);

  if (!open || !chapter) return null;

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !organizationId || !chapter) return;
    if (!file.type.startsWith("image/")) {
      showToast("Please choose an image file.", "error");
      return;
    }
    const supportedTypes = ["image/jpeg", "image/png", "image/webp", "image/svg+xml"];
    if (!supportedTypes.includes(file.type)) {
      showToast("Logo must be a PNG, JPG, WebP, or SVG image.", "error");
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
        // Direct browser PUT fails when R2 CORS does not list the admin origin.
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
      setLogoUrl(uploadedUrl);
      setLogoError(false);
      showToast("Logo uploaded successfully.");
    } catch (err) {
      showToast(err instanceof Error ? `Logo upload failed: ${err.message}` : "Logo upload failed.", "error");
    } finally {
      setLogoUploading(false);
    }
  }

  function handleSelectMember(selected: YouthRepublicMemberLookupResult) {
    setVerifiedVolunteer(selected);
    setSearchQuery(formatSelectedMember(selected));
    setDesignationError(null);
    const designationInputEl = document.getElementById("designation-input");
    designationInputEl?.focus();
  }

  function handleAddMember() {
    if (!verifiedVolunteer) {
      showToast("Please select a verified Youth Republic member first.", "error");
      return;
    }
    if (!designationInput.trim()) {
      setDesignationError("Designation is required to add a member.");
      showToast("Designation is required to add a member.", "error");
      const designationInputEl = document.getElementById("designation-input");
      designationInputEl?.focus();
      return;
    }

    const normalizedCode = verifiedVolunteer.volunteerCode.trim().toUpperCase();
    const term = termInput.trim() || null;
    const isDuplicate = roster.some(
      (m) => m.volunteerCode.trim().toUpperCase() === normalizedCode && (m.term?.trim() || null) === term
    );
    if (isDuplicate) {
      showToast("This member is already on the roster for this term.", "error");
      return;
    }

    setDesignationError(null);

    const newMember: LocalRosterMember = {
      volunteerCode: verifiedVolunteer.volunteerCode,
      fullName: verifiedVolunteer.fullName,
      email: verifiedVolunteer.email ?? null,
      avatarUrl: verifiedVolunteer.avatarUrl ?? null,
      designation: designationInput.trim(),
      term,
      status: "active",
    };

    setRoster((prev) => [...prev, newMember]);
    setVerifiedVolunteer(null);
    setSearchQuery("");
    setDesignationInput("");
    setDesignationError(null);
    setActiveTab("active");
  }

  function handleTransitionStatus(targetIndex: number, newStatus: "active" | "alumni") {
    setRoster((prev) =>
      prev.map((item, idx) => (idx === targetIndex ? { ...item, status: newStatus } : item))
    );
  }

  function handleRemoveMember(targetIndex: number) {
    setRoster((prev) => prev.filter((_, idx) => idx !== targetIndex));
  }

  async function handleSave() {
    if (!name.trim() || saving || !chapter) return;
    setSaving(true);
    try {
      const teamMembersPayload: ChapterTeamMemberPayload[] = roster.map((m) => ({
        volunteerCode: m.volunteerCode,
        fullName: m.fullName,
        email: m.email ?? null,
        avatarUrl: m.avatarUrl ?? null,
        designation: m.designation,
        term: m.term ?? null,
        status: m.status,
      }));

      await updateChapter(
        {
          chapterId: chapter.id,
          name: name.trim(),
          city: city.trim() || null,
          logoUrl: logoUrl.trim() || null,
          about: about.trim() || null,
          teamMembers: teamMembersPayload,
        },
        accessToken
      );

      showToast("Chapter saved successfully.");
      onSuccess?.();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save chapter.", "error");
    } finally {
      setSaving(false);
    }
  }

  const activeMembersWithIdx = roster
    .map((member, originalIndex) => ({ member, originalIndex }))
    .filter(({ member }) => member.status === "active");

  const alumniMembersWithIdx = roster
    .map((member, originalIndex) => ({ member, originalIndex }))
    .filter(({ member }) => member.status === "alumni");

  const displayedMembers =
    activeTab === "active" ? activeMembersWithIdx : alumniMembersWithIdx;

  return (
    <>
      <div className="drawer-backdrop open" onClick={onClose} />
      <div className="drawer open" style={{ maxWidth: 640 }}>
        {/* Header */}
        <div className="drawer-header">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: ".5rem" }}>
              <h2 className="drawer-title">
                {readOnly ? "Chapter Details" : "Edit Chapter"}
              </h2>
              {readOnly && (
                <span className="badge badge-neutral">View Details (Read Only)</span>
              )}
            </div>
            <div style={{ fontSize: "var(--text-sm)", color: "var(--ink-2)", marginTop: ".25rem" }}>
              Manage chapter profile, active leadership roster, and alumni history.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClose}
            aria-label="Close drawer"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="drawer-body">
          {/* Section 1: Chapter Profile */}
          <div style={{ marginBottom: "1.5rem" }}>
            <h3 style={{ fontSize: "var(--text-sm)", fontWeight: 600, marginBottom: ".75rem", color: "var(--ink)" }}>
              Chapter Profile
            </h3>

            <div className="form-group">
              <label className="form-label" htmlFor="chapter-name-input">
                Chapter Name
              </label>
              <input
                id="chapter-name-input"
                aria-label="Chapter Name"
                type="text"
                className="form-input"
                placeholder="e.g. Lahore Chapter"
                value={name}
                disabled={readOnly}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="chapter-city-input">
                City
              </label>
              <input
                id="chapter-city-input"
                aria-label="City"
                type="text"
                className="form-input"
                placeholder="e.g. Lahore"
                value={city}
                disabled={readOnly}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>

            {/* Logo Upload & Preview */}
            <div className="form-group">
              <label className="form-label" htmlFor={fileInputId}>
                Chapter Logo
              </label>
              <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
                {logoUrl && !logoError ? (
                  <img
                    src={logoUrl}
                    alt="Chapter logo"
                    onError={() => setLogoError(true)}
                    style={{
                      width: 54,
                      height: 54,
                      borderRadius: 8,
                      objectFit: "cover",
                      border: "1px solid var(--line)",
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: 54,
                      height: 54,
                      borderRadius: 8,
                      border: "1px dashed var(--line)",
                      display: "grid",
                      placeItems: "center",
                      color: "var(--ink-3)",
                      fontSize: "var(--text-xs)",
                    }}
                  >
                    No Logo
                  </div>
                )}

                {!readOnly && (
                  <div style={{ display: "flex", flexDirection: "column", gap: ".35rem" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: ".5rem", flexWrap: "wrap" }}>
                      <input
                        ref={fileInputRef}
                        id={fileInputId}
                        aria-label="Upload Chapter Logo"
                        type="file"
                        accept="image/*"
                        style={{ fontSize: "var(--text-sm)" }}
                        disabled={logoUploading}
                        onChange={handleLogoUpload}
                      />
                      {logoUrl && !logoUploading && (
                        <button
                          type="button"
                          className="btn btn-danger btn-xs"
                          onClick={() => {
                            setLogoUrl("");
                            setLogoError(false);
                            if (fileInputRef.current) fileInputRef.current.value = "";
                          }}
                        >
                          Remove Logo
                        </button>
                      )}
                    </div>
                    {logoUploading && (
                      <div style={{ fontSize: "var(--text-xs)", color: "var(--ink-2)", marginTop: ".25rem" }}>
                        Uploading logo…
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="chapter-about-input">
                About / Description
              </label>
              <textarea
                id="chapter-about-input"
                aria-label="About / Description"
                className="form-input"
                rows={3}
                placeholder="Brief description of the chapter's focus and mission..."
                value={about}
                disabled={readOnly}
                onChange={(e) => setAbout(e.target.value)}
              />
            </div>
          </div>

          <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "1.25rem 0" }} />

          {/* Section 2: Team Member Roster Lifecycle */}
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: ".75rem" }}>
              <h3 style={{ fontSize: "var(--text-sm)", fontWeight: 600, color: "var(--ink)", margin: 0 }}>
                Chapter Team Roster
              </h3>
            </div>

            {/* Roster Tabs */}
            <div
              role="tablist"
              aria-label="Roster Tabs"
              style={{
                display: "flex",
                gap: ".5rem",
                borderBottom: "1px solid var(--line)",
                marginBottom: "1rem",
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "active"}
                className={`btn btn-xs ${activeTab === "active" ? "btn-primary" : "btn-secondary"}`}
                style={{ borderRadius: "6px 6px 0 0", borderBottom: "none" }}
                onClick={() => setActiveTab("active")}
              >
                Active Leadership ({activeMembersWithIdx.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "alumni"}
                className={`btn btn-xs ${activeTab === "alumni" ? "btn-primary" : "btn-secondary"}`}
                style={{ borderRadius: "6px 6px 0 0", borderBottom: "none" }}
                onClick={() => setActiveTab("alumni")}
              >
                Alumni Roster ({alumniMembersWithIdx.length})
              </button>
            </div>

            {/* Roster List */}
            {rosterLoading ? (
              <div style={{ padding: "1.5rem", textAlign: "center", color: "var(--ink-2)", fontSize: "var(--text-sm)" }}>
                Loading roster…
              </div>
            ) : displayedMembers.length === 0 ? (
              <div
                style={{
                  padding: "1.5rem",
                  textAlign: "center",
                  color: "var(--ink-3)",
                  fontSize: "var(--text-sm)",
                  border: "1px dashed var(--line)",
                  borderRadius: 8,
                  marginBottom: "1rem",
                }}
              >
                {activeTab === "active"
                  ? "No active leadership members on record."
                  : "No alumni members on record."}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: ".65rem", marginBottom: "1rem" }}>
                {displayedMembers.map(({ member, originalIndex }) => (
                  <div
                    key={`${member.volunteerCode}-${member.term}-${originalIndex}`}
                    style={{
                      background: "var(--bg-page)",
                      border: "1px solid var(--line)",
                      borderRadius: 8,
                      padding: ".75rem",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: ".75rem",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: ".75rem", minWidth: 0 }}>
                      <MemberAvatar avatarUrl={member.avatarUrl} fullName={member.fullName} size={34} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: ".45rem", flexWrap: "wrap" }}>
                          <span style={{ fontWeight: 600, fontSize: "var(--text-sm)" }}>
                            {member.fullName}
                          </span>
                          <span className="badge badge-neutral" style={{ fontSize: "11px" }}>
                            {member.volunteerCode}
                          </span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: ".5rem", marginTop: ".2rem", fontSize: "var(--text-xs)" }}>
                          <span style={{ color: "var(--ink)", fontWeight: 500 }}>
                            {member.designation}
                          </span>
                          {member.term && (
                            <span className="badge" style={{ fontSize: "10px" }}>
                              {member.term}
                            </span>
                          )}
                          {member.email && (
                            <span style={{ color: "var(--ink-2)" }}>{member.email}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {!readOnly && (
                      <div style={{ display: "flex", alignItems: "center", gap: ".4rem", flexShrink: 0 }}>
                        {activeTab === "active" ? (
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() => handleTransitionStatus(originalIndex, "alumni")}
                          >
                            Transition to Alumni
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() => handleTransitionStatus(originalIndex, "active")}
                          >
                            Restore to Active
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-danger btn-xs"
                          onClick={() => handleRemoveMember(originalIndex)}
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Section 3: Add Team Member Form (hidden if readOnly) */}
            {!readOnly && (
              <div
                style={{
                  background: "var(--bg-page)",
                  border: "1px solid var(--line)",
                  borderRadius: 8,
                  padding: "1rem",
                  marginTop: "1rem",
                }}
              >
                <div style={{ fontWeight: 600, fontSize: "var(--text-sm)", marginBottom: ".75rem" }}>
                  Add Team Member
                </div>

                {/* Verified Youth Republic Member Search Autocomplete */}
                <YouthRepublicMemberSearch
                  id="yr-id-input"
                  label="Youth Republic ID"
                  ariaLabel="Youth Republic ID"
                  placeholder="Search by name, email, or YR ID..."
                  organizationId={organizationId}
                  accessToken={accessToken}
                  query={searchQuery}
                  onQueryChange={(nextQuery) => {
                    setSearchQuery(nextQuery);
                    if (verifiedVolunteer && nextQuery.trim() !== formatSelectedMember(verifiedVolunteer)) {
                      setVerifiedVolunteer(null);
                    }
                  }}
                  selectedMember={verifiedVolunteer}
                  onSelectMember={handleSelectMember}
                  marginBottom=".75rem"
                />

                {/* Designation & Term Inputs */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: ".65rem", marginBottom: ".75rem" }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" htmlFor="designation-input">
                      Designation <span style={{ color: "var(--red, #e11d48)" }}>*</span>
                    </label>
                    <input
                      id="designation-input"
                      aria-label="Designation"
                      type="text"
                      className={`form-input ${designationError ? "border-red-500" : ""}`}
                      placeholder="e.g. President, Media Lead"
                      value={designationInput}
                      onChange={(e) => {
                        setDesignationInput(e.target.value);
                        if (designationError && e.target.value.trim()) {
                          setDesignationError(null);
                        }
                      }}
                    />
                    {designationError && (
                      <div style={{ color: "var(--red, #e11d48)", fontSize: "var(--text-xs)", marginTop: ".35rem" }}>
                        {designationError}
                      </div>
                    )}
                  </div>

                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" htmlFor="term-input">
                      Tenure / Term
                    </label>
                    <input
                      id="term-input"
                      aria-label="Tenure / Term"
                      type="text"
                      className="form-input"
                      placeholder="e.g. 2026-2027"
                      value={termInput}
                      onChange={(e) => setTermInput(e.target.value)}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!verifiedVolunteer}
                  onClick={handleAddMember}
                >
                  Add to Chapter Roster
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="drawer-footer">
          {readOnly ? (
            <button type="button" className="btn btn-secondary btn-xs" onClick={onClose}>
              Close
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={onClose}
                disabled={saving}
              >
                Cancel
              </button>
              <LoadingButton
                className="btn btn-primary btn-xs"
                disabled={saving || !name.trim()}
                loading={saving}
                loadingText="Saving…"
                onClick={handleSave}
              >
                Save Chapter
              </LoadingButton>
            </>
          )}
        </div>
      </div>
    </>
  );
}
