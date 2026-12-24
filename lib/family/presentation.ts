export const GRADE_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Select grade" },
  { value: "PK", label: "Pre-K" },
  { value: "K", label: "Kindergarten" },
  { value: "1", label: "1st Grade" },
  { value: "2", label: "2nd Grade" },
  { value: "3", label: "3rd Grade" },
  { value: "4", label: "4th Grade" },
  { value: "5", label: "5th Grade" },
  { value: "6", label: "6th Grade" },
  { value: "7", label: "7th Grade" },
  { value: "8", label: "8th Grade" },
  { value: "9", label: "9th Grade" },
  { value: "10", label: "10th Grade" },
  { value: "11", label: "11th Grade" },
  { value: "12", label: "12th Grade" },
];

export type FamilyChild = {
  id: string;
  first_name: string;
  date_of_birth: string | null;
  grade_level?: string | null;
  member_status: "not_invited" | "invited" | "active";
  invited_email?: string | null;
  invited_phone?: string | null;
  profile_image?: string | null;
  pin_set_at?: string | null;
  kid_sage_tone?: string | null;
};

export function familyInitials(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 1).toUpperCase();
  return `${parts[0]!.slice(0, 1)}${parts[parts.length - 1]!.slice(0, 1)}`.toUpperCase();
}

export function formatChildAge(dateOfBirth: string | null | undefined): string {
  if (!dateOfBirth) return "Age not set";
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return "Age not set";
  const now = new Date();
  let years = now.getFullYear() - dob.getFullYear();
  const month = now.getMonth() - dob.getMonth();
  if (month < 0 || (month === 0 && now.getDate() < dob.getDate())) years -= 1;
  if (years < 0) return "Age not set";
  return years === 1 ? "1 year" : `${years} years`;
}

export function gradeLabel(grade: string | null | undefined): string | null {
  const value = (grade ?? "").trim();
  if (!value) return null;
  return GRADE_OPTIONS.find((option) => option.value === value)?.label ?? value;
}

export function childAccessLabel(child: {
  pin_set_at?: string | null;
  invited_email?: string | null;
  member_status?: string | null;
}): string {
  if (child.pin_set_at) return "PIN access";
  if ((child.invited_email ?? "").trim()) return "Email invite sent";
  if (child.member_status === "active") return "Active";
  if (child.member_status === "invited") return "Invitation pending";
  return "Access not set up";
}

export function communicationPlatformLabel(platform: string | null | undefined): string {
  if (platform === "direct_myvow") return "MyVow";
  if (platform === "civil_communicator") return "Civil Communicator";
  if (platform === "ordinary_email") return "Email";
  return "Not set";
}
