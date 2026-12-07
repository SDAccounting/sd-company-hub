-- Show who an email was sent to as well as who sent it (Docket cards and the filing list).
alter table docket_suggestions add column if not exists to_text text;
alter table docket_file_queue add column if not exists to_text text;
