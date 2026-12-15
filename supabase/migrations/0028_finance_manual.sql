-- Places typed in by hand (cash, bank accounts, deposits, bonds), and the rates that let currencies be added up.

-- 'synced' places are written by the finance-sync function, 'manual'
-- ones by the owner through finance_set_amounts() below.
alter table public.finance_accounts
  add column kind text not null default 'synced' check (kind in ('synced', 'manual'));

-- One row for each place and currency: 'cash-usd', 'bonds-uah' and so on.
insert into public.finance_accounts (slug, name, currency, kind)
select place.slug || '-' || lower(currency.code), place.name, currency.code, 'manual'
  from (values ('cash', 'Cash'), ('bank', 'Bank accounts'),
               ('deposits', 'Deposits'), ('bonds', 'Bonds')) as place (slug, name)
 cross join (values ('USD'), ('EUR'), ('UAH')) as currency (code);

/*
 * The National Bank's official rate for each day: hryvnia for one unit.
 * Kept by day so an old total keeps the rate it had. Public figures, but
 * locked like the rest: nobody else has a use for them here.
 */
create table public.finance_rates (
  day date not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  uah numeric not null check (uah > 0 and uah < 1e6),
  primary key (day, currency)
);

alter table public.finance_rates enable row level security;

create policy finance_rates_owner on public.finance_rates
  for select to authenticated using (public.is_owner());

revoke all on public.finance_rates from anon, authenticated, service_role;
grant select on public.finance_rates to authenticated;
grant select, insert, update on public.finance_rates to service_role;

/*
 * Saves how much there is now in one typed-in place. The ONE way to write a balance
 * through the API, so it is narrow: the owner only, typed-in
 * places only, today only. The tables themselves stay closed to writing.
 *
 * Null leaves a currency as it was; zero says there is none left.
 *
 * SECURITY DEFINER because the owner has no write access to the tables,
 * which makes the is_owner() check here the lock. The upper limit also
 * turns away NaN, which Postgres sorts above every number.
 */
create or replace function public.finance_set_amounts(
  p_place text,
  p_usd numeric default null,
  p_eur numeric default null,
  p_uah numeric default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_day date := (now() at time zone 'Europe/Kyiv')::date;
  v_slug text;
  v_amount numeric;
  v_account uuid;
begin
  if not public.is_owner() then
    raise exception 'finance: not allowed' using errcode = '42501';
  end if;

  if p_place is null or p_place not in ('cash', 'bank', 'deposits', 'bonds') then
    raise exception 'finance: no such place' using errcode = '22023';
  end if;

  for v_slug, v_amount in
    values (p_place || '-usd', p_usd), (p_place || '-eur', p_eur), (p_place || '-uah', p_uah)
  loop
    continue when v_amount is null;

    if v_amount < 0 or v_amount >= 1e12 then
      raise exception 'finance: amount out of range' using errcode = '22003';
    end if;

    update public.finance_accounts
       set last_success_at = now(), last_attempt_at = now()
     where slug = v_slug and kind = 'manual'
    returning id into strict v_account;

    insert into public.finance_snapshots (account_id, day, amount, taken_at)
    values (v_account, v_day, v_amount, now())
    on conflict (account_id, day)
      do update set amount = excluded.amount, taken_at = excluded.taken_at;
  end loop;
end;
$$;

revoke all on function public.finance_set_amounts(text, numeric, numeric, numeric) from public, anon;
grant execute on function public.finance_set_amounts(text, numeric, numeric, numeric) to authenticated;
