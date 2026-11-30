"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { startImpersonation } from "@/lib/impersonationClient";
import { normalizeImpersonationReason } from "@/lib/impersonationPolicy";
import type { TeamMember } from "./TeamAccessProvider";

const ERROR_COPY: Record<string, string> = {
  forbidden: "Only the platform owner can view as another user.",
  reason_required: "A reason is required.",
  reason_too_long: "Keep the reason under 1000 characters.",
  cannot_impersonate_self: "You are already signed in as this person.",
  cannot_impersonate_platform_owner: "Another platform owner can't be viewed this way.",
  target_inactive: "That account is inactive or expired.",
  not_found: "That account was not found.",
  target_required: "Choose a team member to view as.",
};

export function ViewAsMemberDialog({
  member,
  accessToken,
  onClose,
}: {
  member: TeamMember | null;
  accessToken: string | null;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function close() {
    if (pending) return;
    setReason("");
    setError(null);
    onClose();
  }

  async function submit() {
    if (!member || !accessToken || pending) return;
    let cleaned = "";
    try {
      cleaned = normalizeImpersonationReason(reason);
    } catch {
      setError(ERROR_COPY.reason_required);
      return;
    }
    setPending(true);
    setError(null);
    try {
      await startImpersonation(accessToken, { targetStaffId: member.id, reason: cleaned });
      window.location.assign("/");
    } catch (err) {
      const code = err instanceof Error ? err.message : "request_failed";
      setError(ERROR_COPY[code] ?? "Couldn't start this view. Try again.");
      setPending(false);
    }
  }

  return (
    <Modal
      isOpen={member !== null}
      onClose={close}
      title={member ? `View as ${member.fullName}` : "View as"}
      description="You'll see ZahraOS as this person for 30 minutes. Their password is not changed. Writes are blocked."
      maxWidth={460}
      footer={
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={close} disabled={pending}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => { void submit(); }} disabled={pending}>
            {pending ? "Starting…" : "View as"}
          </button>
        </>
      }
    >
      <label className="flex flex-col gap-1 text-sm" htmlFor="view-as-reason">
        <span className="font-medium text-[var(--ink)]">Reason</span>
        <textarea
          id="view-as-reason"
          className="search-input"
          style={{ minHeight: 96, width: "100%", resize: "vertical" }}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Why are you viewing this account?"
          required
        />
      </label>
      {error && <p className="mt-3 text-sm text-[var(--st-neg-fg)]">{error}</p>}
    </Modal>
  );
}
