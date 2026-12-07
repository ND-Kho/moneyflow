-- Keep existing rows while enforcing valid amounts on new writes and updates.
do $$
begin
  perform set_config('lock_timeout', '3s', true);

  if not exists (
    select 1 from pg_constraint
    where conname = 'transactions_amount_safe_integer'
      and conrelid = 'public.transactions'::regclass
  ) then
    alter table public.transactions
      add constraint transactions_amount_safe_integer
      check (amount between 1 and 9007199254740991 and amount = trunc(amount)) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'monthly_budgets_amount_safe_integer'
      and conrelid = 'public.monthly_budgets'::regclass
  ) then
    alter table public.monthly_budgets
      add constraint monthly_budgets_amount_safe_integer
      check (amount between 1 and 9007199254740991 and amount = trunc(amount)) not valid;
  end if;

  -- Financial dates use the calendar date in Vietnam, even when Postgres runs in UTC.
  if not exists (
    select 1 from pg_constraint
    where conname = 'transactions_date_not_in_future_vn'
      and conrelid = 'public.transactions'::regclass
  ) then
    alter table public.transactions
      add constraint transactions_date_not_in_future_vn
      check (transaction_date <= (current_timestamp at time zone 'Asia/Ho_Chi_Minh')::date) not valid;
  end if;
  alter table public.transactions
    drop constraint if exists transactions_date_not_in_future;
end $$;
