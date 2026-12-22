const LIBRARY = "/sites/sdaccounting/shared documents/";

/**
 * Turns the SharePoint link to a client's Claude folder into its path in the library
 * ("Clients/JDS HVAC Solutions Inc/Claude"), which is how Claude opens it.
 * Accepts the plain folder link or the address-bar link; "Copy link" sharing links hide the path, so they return null.
 */
export function claudeFolderPath(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "https:" || u.hostname.toLowerCase() !== "sdaccounting.sharepoint.com") return null;
    const full = u.searchParams.get("id") ?? decodeURIComponent(u.pathname);
    if (!full.toLowerCase().startsWith(LIBRARY)) return null;
    const path = full.slice(LIBRARY.length).replace(/\/+$/, "");
    return /^Clients\/[^/]+\/Claude$/i.test(path) ? path : null;
  } catch {
    return null;
  }
}

/** The sentence added to a Claude request so it reads the client's folder first. Empty when the client has no folder. */
export function claudeFolderNote(url: string | null | undefined): string {
  const path = claudeFolderPath(url);
  return path ? ` First read this client's Claude folder in the S&D Accounting SharePoint: "${path}", and the firm rules in "Company/SOP/Month-End Firm Rules".` : "";
}
