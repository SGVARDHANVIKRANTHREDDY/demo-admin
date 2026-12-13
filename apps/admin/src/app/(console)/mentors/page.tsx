import type { Metadata } from "next";
import { requirePermission } from "@buildx/auth/server";
import { PlaceholderPage } from "@buildx/ui/blocks/placeholder-page";

export const metadata: Metadata = { title: "Faculty Mentors & Reviewers" };

export default async function MentorsPage() {
  await requirePermission("mentors:write");
  return (
    <PlaceholderPage
      title="Mentors & Reviewers"
      description="Assign faculty mentors and domain reviewers to departments and student teams."
      team="admin"
      issue="BUILDX-MENTORS"
      breadcrumbs={[{ label: "Departments", href: "/departments" }, { label: "Mentors" }]}
      capabilities={[
        "Enroll faculty_mentor and reviewer accounts",
        "Track mentor review turnaround and load",
        "Manage department review rubric assignments",
      ]}
    />
  );
}
