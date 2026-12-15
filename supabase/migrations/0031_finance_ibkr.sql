-- IBKR, read from its daily report. The token and the report's number are
-- Edge Function secrets, IBKR_FLEX_TOKEN and IBKR_FLEX_QUERY_ID. No
-- account number is saved.

-- The report is for an earlier day than the one it is fetched on. The
-- balance is still saved under the day it was fetched, as everything else
-- is, so that one day's total is made of one day's rows; this says which
-- day it is really from. Null where the balance was read live.
alter table public.finance_snapshots add column as_of date;

-- One more reason: the report's number, or what was put in it, is wrong.
alter table public.finance_accounts drop constraint finance_accounts_last_error_check;
alter table public.finance_accounts add constraint finance_accounts_last_error_check
  check (last_error in (
    'not_configured', 'key_expired', 'key_rejected', 'key_not_read_only',
    'location_refused', 'report_rejected', 'provider_unavailable', 'bad_reply'
  ));

insert into public.finance_accounts (slug, name, currency) values ('ibkr', 'IBKR', 'USD');
