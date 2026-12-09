begin;

-- Bootstrap a new project before the security and feature migrations run.
-- Existing MoneyFlow projects already have these tables and their permissions.
do $$
begin
  if to_regclass('public.transactions') is null then
    create table public.transactions (
      id bigint generated always as identity primary key,
      user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
      type text not null,
      title text not null,
      amount numeric not null,
      category text not null,
      transaction_date date not null,
      note text not null default '',
      icon text not null default '💳',
      created_at timestamptz not null default now()
    );

    alter table public.transactions enable row level security;
    revoke all on table public.transactions from public, anon, authenticated;
    grant select, insert, update, delete on table public.transactions to authenticated;
  end if;

  if to_regclass('public.monthly_budgets') is null then
    create table public.monthly_budgets (
      id bigint generated always as identity primary key,
      user_id uuid not null references auth.users(id) on delete cascade,
      month_key text not null,
      amount numeric not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    alter table public.monthly_budgets enable row level security;
    revoke all on table public.monthly_budgets from public, anon, authenticated;
    grant select, insert, update, delete on table public.monthly_budgets to authenticated;
  end if;
end;
$$;

commit;
