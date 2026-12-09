begin;

set local lock_timeout = '3s';

alter table public.transactions
  add column receipt_sha256 text
    check (receipt_sha256 is null or receipt_sha256 ~ '^[0-9a-f]{64}$');

create index transactions_owner_receipt_sha256_idx
  on public.transactions (user_id, receipt_sha256) where receipt_sha256 is not null;
create index transactions_owner_date_amount_idx
  on public.transactions (user_id, transaction_date, amount);

create table public.monthly_category_budgets (
  user_id uuid not null references auth.users(id) on delete cascade,
  month_key text not null check (month_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  category_key text not null check (char_length(btrim(category_key)) between 1 and 60),
  category text not null check (char_length(btrim(category)) between 1 and 60),
  amount bigint not null check (amount between 1 and 9007199254740991),
  primary key (user_id, month_key, category_key)
);

create table public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  category text not null check (char_length(btrim(category)) between 1 and 60),
  type text not null check (type in ('income', 'expense')),
  amount bigint check (amount between 1 and 9007199254740991),
  day_of_month smallint not null check (day_of_month between 1 and 31),
  next_due_on date not null,
  remind_on date check (remind_on >= next_due_on),
  archived boolean not null default false,
  unique (user_id, id)
);

alter table public.monthly_category_budgets enable row level security;
alter table public.recurring_rules enable row level security;
revoke all on public.monthly_category_budgets, public.recurring_rules from public, anon, authenticated;
grant select, insert, update, delete on public.monthly_category_budgets to authenticated;
grant select, insert, update on public.recurring_rules to authenticated;

create policy "category_budget_owner" on public.monthly_category_budgets
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "recurring_rule_owner" on public.recurring_rules
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.transactions
  add column recurring_rule_id uuid,
  add column recurring_due_on date,
  add constraint transactions_recurring_rule_owner_fk
    foreign key (user_id, recurring_rule_id) references public.recurring_rules(user_id, id),
  add constraint transactions_recurring_period_complete
    check ((recurring_rule_id is null) = (recurring_due_on is null)),
  add constraint transactions_recurring_period_unique unique (recurring_rule_id, recurring_due_on);

create function public.resolve_moneyflow_reminder(
  p_rule_id uuid,
  p_due_on date,
  p_action text,
  p_title text default null,
  p_amount bigint default null,
  p_category text default null,
  p_type text default null,
  p_date date default null,
  p_note text default null,
  p_icon text default null,
  p_existing_id bigint default null
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  rule public.recurring_rules%rowtype;
  saved public.transactions%rowtype;
  next_month date;
  today date := (current_timestamp at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if owner_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;

  select * into rule from public.recurring_rules
    where id = p_rule_id and user_id = owner_id and not archived for update;

  if not found or p_due_on is distinct from rule.next_due_on or rule.next_due_on > today then
    raise exception using errcode = 'P0001', message = 'Reminder no longer available for this period';
  end if;

  case p_action
    when 'save' then
      insert into public.transactions (
        user_id, title, amount, category, type, transaction_date, note, icon,
        recurring_rule_id, recurring_due_on
      ) values (
        owner_id, p_title, p_amount, p_category, p_type, p_date,
        coalesce(p_note, ''), coalesce(p_icon, '💳'), rule.id, rule.next_due_on
      ) returning * into saved;
    when 'link' then
      update public.transactions as t
        set recurring_rule_id = rule.id, recurring_due_on = rule.next_due_on
        where t.user_id = owner_id and t.id = p_existing_id
          and t.type = rule.type and t.recurring_rule_id is null
        returning * into saved;
      if not found then
        raise exception using errcode = 'P0001', message = 'Transaction unavailable for linking';
      end if;
    when 'skip' then
      null;
    else
      raise exception using errcode = '22023', message = 'Invalid reminder action';
  end case;

  next_month := (date_trunc('month', rule.next_due_on::timestamp) + interval '1 month')::date;
  update public.recurring_rules
    set next_due_on = least(next_month + (rule.day_of_month - 1), (next_month + interval '1 month' - interval '1 day')::date),
        remind_on = null
    where id = rule.id and user_id = owner_id
    returning * into rule;

  return jsonb_build_object('rule', to_jsonb(rule), 'transaction',
    case when saved.id is null then null else to_jsonb(saved) end);
end;
$$;

revoke all on function public.resolve_moneyflow_reminder(uuid, date, text, text, bigint, text, text, date, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.resolve_moneyflow_reminder(uuid, date, text, text, bigint, text, text, date, text, text, bigint)
  to authenticated;

commit;
