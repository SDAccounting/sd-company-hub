-- Each client's month-end review profile (plain text), sent to Claude with the review.
alter table clients add column if not exists review_profile text;
