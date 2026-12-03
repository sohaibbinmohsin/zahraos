"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  searchYouthRepublicMembers,
  type YouthRepublicMemberLookupResult,
} from "@/lib/platformFunctions";

function initials(name: string) {
  return (name || "YR")
    .split(" ")
    .map((p) => p[0])
    .filter(Boolean)
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function formatSelectedMember(member: YouthRepublicMemberLookupResult): string {
  return `${member.fullName} (${member.volunteerCode})`;
}

export function MemberAvatar({
  avatarUrl,
  fullName,
  size = 32,
  className = "avatar",
}: {
  avatarUrl?: string | null;
  fullName: string;
  size?: number;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const trimmedUrl = avatarUrl?.trim() || "";

  if (trimmedUrl && failedUrl !== trimmedUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={trimmedUrl}
        alt={fullName}
        onError={() => setFailedUrl(trimmedUrl)}
        className={className}
        style={{
          width: size,
          height: size,
          borderRadius: "50%",
          objectFit: "cover",
          flexShrink: 0,
        }}
      />
    );
  }

  return (
    <div
      className={className}
      aria-label={fullName}
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        backgroundColor: "var(--surface-sunken, #f1f5f9)",
        display: "grid",
        placeItems: "center",
        fontSize: size <= 32 ? "var(--text-xs)" : "var(--text-sm)",
        fontWeight: 600,
        color: "var(--ink-2)",
        flexShrink: 0,
        userSelect: "none",
      }}
    >
      {initials(fullName)}
    </div>
  );
}

export interface YouthRepublicMemberSearchProps {
  id?: string;
  label?: string;
  ariaLabel?: string;
  placeholder?: string;
  organizationId: string;
  accessToken: string;
  query: string;
  onQueryChange: (query: string) => void;
  selectedMember: YouthRepublicMemberLookupResult | null;
  onSelectMember: (member: YouthRepublicMemberLookupResult) => void;
  onClearSelection?: () => void;
  searchEnabled?: boolean;
  helperText?: React.ReactNode;
  errorText?: string | null;
  marginBottom?: string;
  showSelectedCard?: boolean;
  allowClear?: boolean;
}

export function YouthRepublicMemberSearch({
  id,
  label = "Youth Republic ID",
  ariaLabel = "Youth Republic ID",
  placeholder = "Search by name, email, or YR ID...",
  organizationId,
  accessToken,
  query,
  onQueryChange,
  selectedMember,
  onSelectMember,
  onClearSelection,
  searchEnabled = true,
  helperText,
  errorText,
  marginBottom,
  showSelectedCard = true,
  allowClear = false,
}: YouthRepublicMemberSearchProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  const [searchState, setSearchState] = useState<{
    query: string;
    results: YouthRepublicMemberLookupResult[];
  }>({ query: "", results: [] });
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const trimmed = query.trim();
  const isSelectedQuery = Boolean(
    selectedMember && formatSelectedMember(selectedMember) === trimmed,
  );
  const shouldSearch =
    searchEnabled && !isSelectedQuery && trimmed.length >= 2 && Boolean(organizationId);
  const isSearching = shouldSearch && searchState.query !== trimmed;
  const searchResults = searchState.query === trimmed ? searchState.results : [];

  // Close dropdown on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Debounced verified-member search autocomplete (300ms)
  useEffect(() => {
    if (!shouldSearch) return;
    let cancelled = false;

    const timer = setTimeout(async () => {
      try {
        const res = await searchYouthRepublicMembers(
          { organizationId, query: trimmed },
          accessToken
        );
        if (!cancelled) {
          setSearchState({ query: trimmed, results: res.members || [] });
          setIsDropdownOpen(true);
        }
      } catch {
        if (!cancelled) {
          setSearchState({ query: trimmed, results: [] });
          setIsDropdownOpen(true);
        }
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [shouldSearch, trimmed, organizationId, accessToken]);

  function handleOptionSelect(member: YouthRepublicMemberLookupResult) {
    setIsDropdownOpen(false);
    onSelectMember(member);
  }

  return (
    <>
      <div
        className="form-group"
        style={marginBottom ? { marginBottom } : undefined}
      >
        <label className="form-label" htmlFor={inputId}>
          {label}
        </label>
        <div ref={dropdownRef} style={{ position: "relative" }}>
          <input
            id={inputId}
            aria-label={ariaLabel}
            aria-busy={isSearching || undefined}
            type="text"
            className="form-input"
            placeholder={placeholder}
            value={query}
            style={{ paddingRight: "2.25rem" }}
            onChange={(e) => {
              const nextQuery = e.target.value;
              if (nextQuery.trim().length < 2) {
                setIsDropdownOpen(false);
              }
              onQueryChange(nextQuery);
            }}
            onFocus={() => {
              if (shouldSearch && searchResults.length > 0) {
                setIsDropdownOpen(true);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
              }
            }}
          />

          {isSearching && (
            <span
              role="status"
              aria-label="Searching verified members"
              style={{
                position: "absolute",
                right: "0.75rem",
                top: "50%",
                transform: "translateY(-50%)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                color: "var(--ink-2)",
                pointerEvents: "none",
              }}
            >
              <span className="btn-spinner" aria-hidden="true" style={{ width: 15, height: 15 }} />
            </span>
          )}

          {/* Floating Autocomplete Dropdown (verified members only) */}
          {shouldSearch && isDropdownOpen && (
            <div
              role="listbox"
              aria-label="Volunteer search results"
              style={{
                position: "absolute",
                top: "100%",
                left: 0,
                right: 0,
                zIndex: 50,
                marginTop: "4px",
                backgroundColor: "#ffffff",
                border: "1px solid var(--line, #e2e8f0)",
                borderRadius: "12px",
                boxShadow: "0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)",
                maxHeight: "260px",
                overflowY: "auto",
              }}
              className="absolute z-50 mt-1 w-full bg-white border rounded-xl shadow-lg"
            >
              {isSearching ? (
                <div style={{ padding: "0.75rem 1rem", fontSize: "var(--text-sm)", color: "var(--ink-2)" }}>
                  Searching members…
                </div>
              ) : searchResults.length === 0 ? (
                <div
                  style={{ padding: "0.75rem 1rem", fontSize: "var(--text-sm)", color: "var(--ink-2)" }}
                >
                  {"No active verified members found matching '" + trimmed + "'"}
                </div>
              ) : (
                searchResults.map((m) => (
                  <div
                    key={m.volunteerCode}
                    role="option"
                    aria-selected={selectedMember?.volunteerCode === m.volunteerCode}
                    tabIndex={0}
                    onMouseDown={(e) => {
                      e.preventDefault();
                    }}
                    onClick={() => handleOptionSelect(m)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleOptionSelect(m);
                      }
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "0.6rem 0.85rem",
                      cursor: "pointer",
                      borderBottom: "1px solid var(--line, #f1f5f9)",
                    }}
                    className="search-result-item hover:bg-[var(--surface-sunken,#f8fafc)]"
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0 }}>
                      <MemberAvatar avatarUrl={m.avatarUrl} fullName={m.fullName} size={32} />
                      <div style={{ minWidth: 0 }}>
                        <div
                          className="font-bold text-sm text-[var(--ink)]"
                          style={{ fontWeight: 600, fontSize: "var(--text-sm)", color: "var(--ink)" }}
                        >
                          {m.fullName}
                        </div>
                        {m.email && (
                          <div
                            className="text-xs text-[var(--ink-2)]"
                            style={{ fontSize: "var(--text-xs)", color: "var(--ink-2)" }}
                          >
                            {m.email}
                          </div>
                        )}
                      </div>
                    </div>
                    <span
                      className="font-mono text-xs bg-[var(--surface-sunken)] px-1.5 py-0.5 rounded border"
                      style={{
                        fontFamily: "monospace",
                        fontSize: "11px",
                        padding: "2px 6px",
                        borderRadius: "4px",
                        border: "1px solid var(--line, #e2e8f0)",
                        background: "var(--surface-sunken, #f8fafc)",
                        flexShrink: 0,
                      }}
                    >
                      {m.volunteerCode}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {errorText && (
          <div style={{ color: "var(--red, #e11d48)", fontSize: "var(--text-xs)", marginTop: ".35rem" }}>
            {errorText}
          </div>
        )}

        {helperText && (
          <div style={{ fontSize: "var(--text-xs)", color: "var(--ink-2)", marginTop: ".35rem" }}>
            {helperText}
          </div>
        )}
      </div>

      {showSelectedCard && selectedMember && (
        <div
          style={{
            background: "#fff",
            border: "1px solid var(--line)",
            borderRadius: 6,
            padding: ".65rem .85rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: ".5rem",
            marginBottom: ".85rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: ".65rem", minWidth: 0 }}>
            <MemberAvatar avatarUrl={selectedMember.avatarUrl} fullName={selectedMember.fullName} size={32} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: "var(--text-sm)" }}>
                {selectedMember.fullName}
              </div>
              {selectedMember.email && (
                <div style={{ fontSize: "var(--text-xs)", color: "var(--ink-2)" }}>
                  {selectedMember.email}
                </div>
              )}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: ".5rem", flexShrink: 0 }}>
            <span className="badge badge-pos">Verified YR Member</span>
            {allowClear && onClearSelection && (
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={onClearSelection}
                aria-label="Clear selected Youth Republic member"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
