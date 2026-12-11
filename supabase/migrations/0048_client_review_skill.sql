-- Optional override for the name of a client's month-end-review skill (default month-end-review-<slug of display_name>).
alter table clients add column if not exists review_skill text;
