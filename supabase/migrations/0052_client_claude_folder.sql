-- SharePoint link to the client's Claude folder (profile, vendor list, brain, monthly punch lists).
-- When it is set, the review reads that folder instead of clients.review_profile.
alter table clients add column if not exists claude_folder_url text;
