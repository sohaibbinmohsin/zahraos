import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { CandidateProfileCard, calculateAge } from "./CandidateProfileCard";

describe("calculateAge", () => {
  it("calculates exact age accounting for birthday not yet reached this year", () => {
    const ref = new Date(2026, 5, 10); // 10 Jun 2026
    expect(calculateAge("2005-06-15", ref)).toBe(20);
    expect(calculateAge("2005-06-10", ref)).toBe(21);
    expect(calculateAge("2005-01-01", ref)).toBe(21);
  });

  it("returns null for invalid or missing dates", () => {
    expect(calculateAge(null)).toBeNull();
    expect(calculateAge("")).toBeNull();
    expect(calculateAge("not-a-date")).toBeNull();
  });
});

describe("CandidateProfileCard", () => {
  it("renders profile picture, calculated age, institution, chapter, and collapsible emergency/ID details", () => {
    render(
      <CandidateProfileCard
        name="Aisha Khan"
        volunteerCode="YR-2026-000101"
        email="aisha@example.com"
        phone="03001234567"
        city="Lahore"
        province="Punjab"
        institution="LUMS"
        institutionBranch="Main Campus"
        degreeProgram="BS Computer Science"
        dob="2005-01-15"
        gender="female"
        idDocType="cnic"
        idDocNumber="35202-1234567-1"
        volunteerStatus="active"
        emergencyContact={{ name: "Tariq Khan", phone: "03009998877" }}
        guardianName="Tariq Khan"
        guardianContact="03009998877"
        profilePictureUrl="https://cdn.example.com/aisha.png"
        chapterName="Rizq Lahore Chapter"
      />,
    );

    const avatar = screen.getByAltText("Aisha Khan's profile picture");
    expect(avatar).toHaveAttribute("src", "https://cdn.example.com/aisha.png");
    expect(screen.getByText(/yrs \(15[- ]Jan[- ]2005\)/i)).toBeInTheDocument();
    expect(screen.getByText("Lahore, Punjab")).toBeInTheDocument();
    expect(screen.getByText(/LUMS — Main Campus · BS Computer Science/)).toBeInTheDocument();
    expect(screen.getByText("Rizq Lahore Chapter")).toBeInTheDocument();
    expect(screen.getByText("CNIC Verified")).toBeInTheDocument();

    // Secondary details start collapsed
    expect(screen.queryByText("35202-1234567-1")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Emergency, Guardian & ID Details/i }));
    expect(screen.getByText("35202-1234567-1")).toBeInTheDocument();
    expect(screen.getAllByText("Tariq Khan · 03009998877")).toHaveLength(2);
  });

  it("falls back to initials when profilePictureUrl is missing", () => {
    render(<CandidateProfileCard name="Moeeda Hussain" />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("MH")).toBeInTheDocument();
  });
});
