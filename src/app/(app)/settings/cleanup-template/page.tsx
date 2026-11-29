import { redirect } from "next/navigation";

// Moved: the default checklist now lives in the Cleanup Ops Settings tab.
export default function CleanupTemplateSettingsMoved() {
  redirect("/cleanup-ops/settings");
}
