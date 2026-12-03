"use client";

import { useEffect, useRef, useState } from "react";
import type { YouthRepublicMemberLookupResult } from "@/lib/platformFunctions";
import {
  formatSelectedMember,
  YouthRepublicMemberSearch,
} from "./YouthRepublicMemberSearch";

export interface YouthRepublicIdFieldProps {
  value: string;
  onChange: (value: string) => void;
  organizationId: string;
  accessToken: string;
  onUnverifiedQueryChange?: (hasUnverifiedQuery: boolean) => void;
  error?: string | null;
}

export function YouthRepublicIdField({
  value,
  onChange,
  organizationId,
  accessToken,
  onUnverifiedQueryChange,
  error,
}: YouthRepublicIdFieldProps) {
  const [query, setQuery] = useState(value);
  const [selectedMember, setSelectedMember] = useState<YouthRepublicMemberLookupResult | null>(null);
  const [searchEnabled, setSearchEnabled] = useState(false);
  const committedValueRef = useRef(value);

  useEffect(() => {
    if (value !== committedValueRef.current) {
      committedValueRef.current = value;
      setQuery(value);
      setSelectedMember(null);
      setSearchEnabled(false);
      onUnverifiedQueryChange?.(false);
    }
  }, [value, onUnverifiedQueryChange]);

  function handleQueryChange(nextQuery: string) {
    setQuery(nextQuery);
    if (selectedMember && nextQuery.trim() === formatSelectedMember(selectedMember)) {
      return;
    }

    setSelectedMember(null);
    setSearchEnabled(true);
    if (committedValueRef.current !== "") {
      committedValueRef.current = "";
      onChange("");
    }
    onUnverifiedQueryChange?.(nextQuery.trim().length > 0);
  }

  function handleSelectMember(member: YouthRepublicMemberLookupResult) {
    setSelectedMember(member);
    setQuery(formatSelectedMember(member));
    setSearchEnabled(false);
    committedValueRef.current = member.volunteerCode;
    onChange(member.volunteerCode);
    onUnverifiedQueryChange?.(false);
  }

  function handleClearSelection() {
    setSelectedMember(null);
    setQuery("");
    setSearchEnabled(false);
    committedValueRef.current = "";
    onChange("");
    onUnverifiedQueryChange?.(false);
  }

  return (
    <YouthRepublicMemberSearch
      label="Youth Republic ID"
      ariaLabel="Youth Republic ID"
      placeholder="Search by name, email, or YR ID..."
      organizationId={organizationId}
      accessToken={accessToken}
      query={query}
      onQueryChange={handleQueryChange}
      selectedMember={selectedMember}
      onSelectMember={handleSelectMember}
      onClearSelection={handleClearSelection}
      searchEnabled={searchEnabled}
      allowClear={true}
      errorText={error}
      helperText="Optional. Leave blank if you do not have it yet. City Leads, Chapter Leads, and anyone below Org Admin need it before they can verify hours."
    />
  );
}
