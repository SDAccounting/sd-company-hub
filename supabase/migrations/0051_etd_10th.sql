-- ETD remittance due the 10th. Clients who remit twice a month (10th and 25th) now have two
-- separate schedules, each tracked and ticked off on its own: 'etd_10' (the 10th) and the existing
-- 'etd_b' (the 25th). Clients who remit once a month stay on 'payroll_remittance' (the 15th).
alter type tax_type add value if not exists 'etd_10'; -- ETD, 10th of the month
