import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { SettingsContent } from "@/components/settings/settings-content";

export default async function SettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: profile } = user
    ? await supabase.from("users").select("full_name, email, timezone").eq("id", user.id).single()
    : { data: null };

  return (
    <div className="p-6 md:p-8">
      <h1 className="font-heading text-[24px] font-semibold leading-8 text-foreground mb-2">
        Settings
      </h1>
      <Suspense fallback={<p className="text-[13px] leading-5 text-[#5C6568]">Loading settings…</p>}>
        <SettingsContent profile={profile} userId={user?.id ?? null} />
      </Suspense>
    </div>
  );
}
