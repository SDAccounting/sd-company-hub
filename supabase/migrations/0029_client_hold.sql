-- "Client did not pay or approve": keeps a remittance open on the tracker but
-- stops it showing up in the daily reminder emails until the client comes through.
alter table remit_cells add column if not exists client_hold boolean not null default false;
