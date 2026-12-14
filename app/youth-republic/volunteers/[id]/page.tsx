"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  getVolunteerDetail,
  type VolunteerDetail,
} from "@/lib/youthRepublicFunctions";
import { useSelectedOrg, useShellStaffToken } from "@/components/shell/AppShell";
import { DetailSkeleton } from "@/components/ui/skeletons";
import { CandidateProfileCard } from "@/components/youth-republic/CandidateProfileCard";

export default function YouthRepublicVolunteerDetailPage() {
  const organizationId = useSelectedOrg();
  const staffToken = useShellStaffToken();
  const { id } = useParams<{ id: string }>();
  const [detail, setDetail] = useState<VolunteerDetail | null>(null);

  useEffect(() => {
    async function load() {
      if (!organizationId || !staffToken) return;
      const result = await getVolunteerDetail({ organizationId, volunteerId: id }, staffToken);
      setDetail(result);
    }
    load();
  }, [organizationId, staffToken, id]);

  if (!organizationId) return <p>Select an organization to see this volunteer.</p>;
  if (!detail) return <DetailSkeleton />;

  return (
    <div className="space-y-8">
      <CandidateProfileCard
        name={detail.fullName}
        volunteerCode={detail.volunteerCode}
        email={detail.email}
        phone={detail.phone}
        city={detail.city}
        province={detail.province}
        institution={detail.institution}
        institutionBranch={detail.institutionBranch}
        degreeProgram={detail.degreeProgram}
        dob={detail.dob}
        gender={detail.gender}
        idDocType={detail.idDocType}
        idDocNumber={detail.idDocNumber}
        volunteerStatus={detail.status}
        emergencyContact={detail.emergencyContact}
        guardianName={detail.guardianName}
        guardianContact={detail.guardianContact}
        profilePictureUrl={detail.profilePictureUrl}
        chapterName={detail.chapterName}
        statusBadge={{
          label: detail.status === "rejected" ? "Rejected" : detail.status,
          className: detail.status === "active" ? "badge-pos" : detail.status === "rejected" ? "badge-neg" : "badge-neu",
        }}
        defaultExpanded
      />

      <div>
        <h2 className="mb-2 text-lg font-medium">Applications</h2>
        <ul className="space-y-2">
          {detail.applications.map((a) => (
            <li key={a.id} className="rounded border border-gray-200 p-3 text-sm">
              {a.opportunityName} — {a.status}
            </li>
          ))}
        </ul>
      </div>

      <div>
        <h2 className="mb-2 text-lg font-medium">Participations</h2>
        <ul className="space-y-2">
          {detail.participations.map((p) => (
            <li key={p.id} className="rounded border border-gray-200 p-3 text-sm">
              {p.opportunityName} — {p.status}
            </li>
          ))}
        </ul>
      </div>

      <div>
        <h2 className="mb-2 text-lg font-medium">Activity history</h2>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-gray-600">
              <th className="py-2 pr-4">Activity</th>
              <th className="py-2 pr-4">Role</th>
              <th className="py-2 pr-4">Date</th>
              <th className="py-2 pr-4">Hours</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2 pr-4">Admin notes</th>
            </tr>
          </thead>
          <tbody>
            {detail.activity.map((a) => (
              <tr key={a.id} className="border-b border-gray-100">
                <td className="py-2 pr-4">{a.opportunityName}</td>
                <td className="py-2 pr-4">{a.role}</td>
                <td className="py-2 pr-4">{a.activityDate}</td>
                <td className="py-2 pr-4">{a.hoursVerified ?? a.hoursSubmitted}</td>
                <td className="py-2 pr-4">{a.verificationStatus}</td>
                <td className="py-2 pr-4">{a.adminNotes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
