"use client";

import { useState, type ReactNode } from "react";
import { formatVolunteerInstitution } from "@/lib/youthRepublicFunctions";

export function calculateAge(dob: string | null | undefined, now: Date = new Date()): number | null {
  if (!dob) return null;
  const trimmed = dob.trim();
  if (!trimmed) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  let birth: Date;
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    birth = new Date(year, month, day);
    if (birth.getFullYear() !== year || birth.getMonth() !== month || birth.getDate() !== day) {
      return null;
    }
  } else {
    birth = new Date(trimmed);
  }
  if (Number.isNaN(birth.getTime())) return null;

  let age = now.getFullYear() - birth.getFullYear();
  const monthDiff = now.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < birth.getDate())) {
    age -= 1;
  }
  return age >= 0 && age <= 120 ? age : null;
}

function formatDob(dob: string | null | undefined): string | null {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return dob;
  return d.toLocaleDateString("en-PK", { day: "2-digit", month: "short", year: "numeric" });
}

function docTypeLabel(idDocType: string | null | undefined): string {
  if (idDocType === "b_form") return "B-Form";
  if (idDocType === "passport") return "Passport";
  return "CNIC";
}

export function identityClearance(
  status: string | null | undefined,
  idDocType: string | null | undefined,
): { label: string; badge: string } {
  const doc = docTypeLabel(idDocType);
  if (status === "active") return { label: `${doc} Verified`, badge: "badge-pos" };
  if (status === "rejected") return { label: `${doc} Rejected`, badge: "badge-neg" };
  if (status === "inactive") return { label: `${doc} Inactive`, badge: "badge-neu" };
  return { label: `${doc} Not Verified`, badge: "badge-pend" };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export interface CandidateProfileCardProps {
  name: string;
  volunteerCode?: string | null;
  email?: string | null;
  phone?: string | null;
  city?: string | null;
  province?: string | null;
  institution?: string | null;
  institutionBranch?: string | null;
  degreeProgram?: string | null;
  dob?: string | null;
  gender?: string | null;
  idDocType?: string | null;
  idDocNumber?: string | null;
  volunteerStatus?: string | null;
  emergencyContact?: { name: string; phone: string } | null;
  guardianName?: string | null;
  guardianContact?: string | null;
  profilePictureUrl?: string | null;
  chapterName?: string | null;
  statusBadge?: { label: string; className: string } | null;
  extraMeta?: ReactNode;
  defaultExpanded?: boolean;
}

export function CandidateProfileCard({
  name,
  volunteerCode,
  email,
  phone,
  city,
  province,
  institution,
  institutionBranch,
  degreeProgram,
  dob,
  gender,
  idDocType,
  idDocNumber,
  volunteerStatus,
  emergencyContact,
  guardianName,
  guardianContact,
  profilePictureUrl,
  chapterName,
  statusBadge,
  extraMeta,
  defaultExpanded = false,
}: CandidateProfileCardProps) {
  const [imgError, setImgError] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(defaultExpanded);

  const age = calculateAge(dob);
  const formattedDob = formatDob(dob);
  const formattedInst = formatVolunteerInstitution(institution ?? "", institutionBranch);
  const location = [city?.trim(), province?.trim()].filter(Boolean).join(", ");
  const clearance = identityClearance(volunteerStatus, idDocType);
  const docLabel = docTypeLabel(idDocType);
  const hasAvatar = Boolean(profilePictureUrl && !imgError);
  const showGuardian = Boolean(guardianName || guardianContact || (age !== null && age < 18));

  return (
    <div className="p-4 rounded-xl bg-white border border-[var(--line)] shadow-sm space-y-3">
      {/* Header: Avatar, Name, Code, Contact & Status */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          {hasAvatar ? (
            <img
              src={profilePictureUrl!}
              alt={`${name}'s profile picture`}
              onError={() => setImgError(true)}
              className="w-12 h-12 rounded-full object-cover border border-[var(--line)] shrink-0 bg-[var(--surface-sunken)]"
            />
          ) : (
            <div
              aria-hidden="true"
              className="w-12 h-12 rounded-full bg-[var(--surface-sunken)] border border-[var(--line)] flex items-center justify-center text-sm font-bold text-[var(--ink-2)] shrink-0"
            >
              {getInitials(name)}
            </div>
          )}

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-base sm:text-lg font-bold text-[var(--ink)] leading-tight">
                {name}
              </span>
              {volunteerCode && (
                <span className="font-mono text-xs font-semibold text-[var(--ink-2)] bg-[var(--surface-sunken)] px-1.5 py-0.5 rounded border border-[var(--line)]">
                  {volunteerCode}
                </span>
              )}
            </div>
            <div className="text-xs text-[var(--ink-2)] mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              {email && <span className="break-all">{email}</span>}
              {email && phone && <span aria-hidden="true">·</span>}
              {phone && <span className="font-mono">{phone}</span>}
              {(email || phone) && gender && <span aria-hidden="true">·</span>}
              {gender && <span className="capitalize">{gender}</span>}
            </div>
          </div>
        </div>

        {statusBadge && (
          <span className={`badge shrink-0 ${statusBadge.className}`}>
            {statusBadge.label}
          </span>
        )}
      </div>

      {/* Primary Profile Grid */}
      <div className="pt-3 border-t border-[var(--line-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
        <div>
          <span className="text-[var(--ink-3)] block text-[var(--text-2xs)] font-semibold">
            Age &amp; Date of Birth
          </span>
          <span className="font-medium text-[var(--ink)]">
            {age !== null && formattedDob
              ? `${age} yrs (${formattedDob})`
              : formattedDob ?? "Not provided"}
          </span>
        </div>

        <div>
          <span className="text-[var(--ink-3)] block text-[var(--text-2xs)] font-semibold">
            Location
          </span>
          <span className="font-medium text-[var(--ink)]">
            {location || "Not provided"}
          </span>
        </div>

        <div>
          <span className="text-[var(--ink-3)] block text-[var(--text-2xs)] font-semibold">
            Institution &amp; Program
          </span>
          <span className="font-medium text-[var(--ink)]">
            {formattedInst || "Not provided"}
            {degreeProgram ? ` · ${degreeProgram}` : ""}
          </span>
        </div>

        <div>
          <span className="text-[var(--ink-3)] block text-[var(--text-2xs)] font-semibold">
            Rizq Chapter
          </span>
          {chapterName ? (
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full text-[11px] mt-0.5">
              {chapterName}
            </span>
          ) : (
            <span className="text-[var(--ink-3)]">No chapter affiliation</span>
          )}
        </div>

        <div>
          <span className="text-[var(--ink-3)] block text-[var(--text-2xs)] font-semibold">
            Security Clearance
          </span>
          <span className={`badge mt-0.5 ${clearance.badge}`}>{clearance.label}</span>
        </div>

        {extraMeta}
      </div>

      {/* Collapsible Secondary Section: Emergency, Guardian & ID Details */}
      <div className="pt-2 border-t border-[var(--line-subtle)]">
        <button
          type="button"
          className="w-full flex items-center justify-between text-xs font-semibold text-[var(--ink-2)] hover:text-[var(--ink)] py-1 cursor-pointer"
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((prev) => !prev)}
        >
          <span>Emergency, Guardian &amp; ID Details</span>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            className={`transition-transform ${detailsOpen ? "rotate-180" : ""}`}
            aria-hidden="true"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>

        {detailsOpen && (
          <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5 rounded-lg bg-[var(--bg-page)] border border-[var(--line-subtle)] p-3 text-xs">
            <div>
              <span className="text-[var(--ink-3)] block text-[var(--text-2xs)] font-semibold">
                {docLabel} Number
              </span>
              <span className="font-mono font-medium text-[var(--ink)]">
                {idDocNumber || "Not provided"}
              </span>
            </div>

            <div>
              <span className="text-[var(--ink-3)] block text-[var(--text-2xs)] font-semibold">
                Emergency Contact
              </span>
              <span className="font-medium text-[var(--ink)]">
                {emergencyContact
                  ? [emergencyContact.name, emergencyContact.phone].filter(Boolean).join(" · ")
                  : "Not provided"}
              </span>
            </div>

            {showGuardian && (
              <div className="sm:col-span-2">
                <span className="text-[var(--ink-3)] block text-[var(--text-2xs)] font-semibold">
                  Guardian Contact
                </span>
                <span className="font-medium text-[var(--ink)]">
                  {[guardianName, guardianContact].filter(Boolean).join(" · ") || "Not provided"}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
