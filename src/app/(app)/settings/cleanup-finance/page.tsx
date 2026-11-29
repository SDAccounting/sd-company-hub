import { redirect } from "next/navigation";

// Moved: these settings now live in the Cleanup Ops Settings tab.
export default function CleanupFinanceSettingsMoved() {
  redirect("/cleanup-ops/settings");
}
