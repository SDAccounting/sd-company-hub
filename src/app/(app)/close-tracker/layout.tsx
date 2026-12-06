import { createClient } from "@/lib/supabase/server";
import { loadCategories } from "@/lib/close-categories";
import { CategoriesProvider } from "./categories-context";

export default async function CloseTrackerLayout({ children }: { children: React.ReactNode }) {
  const categories = await loadCategories(await createClient());
  return <CategoriesProvider categories={categories}>{children}</CategoriesProvider>;
}
