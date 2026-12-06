"use client";

import { createContext, useContext } from "react";
import { FALLBACK_CATEGORIES, type CloseCategory } from "@/lib/close-categories";

const Ctx = createContext<CloseCategory[]>(FALLBACK_CATEGORIES);

export function CategoriesProvider({ categories, children }: { categories: CloseCategory[]; children: React.ReactNode }) {
  return <Ctx.Provider value={categories}>{children}</Ctx.Provider>;
}

export function useCategories(): CloseCategory[] {
  return useContext(Ctx);
}
