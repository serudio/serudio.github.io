-- Finance trusts the Google sign-in itself, and tries twice each morning.

/*
 * Is the caller the owner, signed in through Google?
 *
 * is_admin() reads two things from the session: the email, and
 * email_verified from user_metadata, which any signed-in user can edit.
 * Enough for a book catalogue; balances should not lean on it. The
 * identity row is written by Supabase from what Google said, and no
 * client can change it.
 *
 * SECURITY DEFINER because auth.identities is closed to API roles. It
 * tells the caller only about themselves. The address is the one in
 * is_admin() and src/config/auth.ts; changing the owner means changing
 * all three.
 */
create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from auth.identities
     where user_id = auth.uid()
       and provider = 'google'
       and lower(identity_data ->> 'email') = 'cestserg@gmail.com'
       and coalesce((identity_data ->> 'email_verified')::boolean, false)
  );
$$;

revoke all on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

alter policy finance_accounts_owner on public.finance_accounts using (public.is_owner());
alter policy finance_snapshots_owner on public.finance_snapshots using (public.is_owner());

/*
 * A second attempt, three hours after the first. A day that is missed
 * cannot be filled in later, and one that was not missed is only
 * replaced by a fresher figure. The command is copied from the first
 * job, so there is one definition of it.
 */
select cron.schedule('finance-sync-daily-again', '0 8 * * *', command)
  from cron.job
 where jobname = 'finance-sync-daily';
