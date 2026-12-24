import { NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";

export async function GET() {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { data, error } = await auth.admin
    .from("children")
    .select(
      "id, first_name, date_of_birth, grade_level, member_status, invited_email, invited_phone, profile_image, pin_set_at, kid_sage_tone"
    )
    .eq("case_id", auth.caseId)
    .is("deleted_at", null)
    .order("first_name");

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const children = ((data ?? []) as {
    id: string;
    first_name: string;
    date_of_birth: string | null;
    grade_level: string | null;
    member_status?: string | null;
    invited_email?: string | null;
    invited_phone?: string | null;
    profile_image?: string | null;
    pin_set_at?: string | null;
    kid_sage_tone?: string | null;
  }[]).map((child) => ({
    id: child.id,
    first_name: child.first_name,
    date_of_birth: child.date_of_birth,
    grade_level: child.grade_level ?? null,
    member_status: (child.member_status === "invited" || child.member_status === "active"
      ? child.member_status
      : "not_invited") as "not_invited" | "invited" | "active",
    invited_email: child.invited_email ?? null,
    invited_phone: child.invited_phone ?? null,
    profile_image: child.profile_image ?? null,
    pin_set_at: child.pin_set_at ?? null,
    kid_sage_tone: child.kid_sage_tone ?? null,
  }));

  return NextResponse.json({ children });
}
