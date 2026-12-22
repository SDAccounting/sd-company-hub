/** Shown instead of the Hub profile box once a client has a Claude folder: that folder is the master copy. */
export function ClaudeFolderCard({ url }: { url: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-700">Claude folder</p>
        <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-orange-600 hover:text-orange-700">
          Open Claude folder →
        </a>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Client Profile, Vendor List, Client Brain and the monthly punch lists. Claude reads these before each review and suggests updates after; nothing is changed until you approve it.
      </p>
    </div>
  );
}
