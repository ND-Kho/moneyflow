begin;

-- Match the integer VND amounts representable by the client.
-- Keep existing rows while enforcing the range on new writes and updates.
alter table public.transactions
  add constraint transactions_amount_safe_integer
  check (amount between 1 and 9007199254740991 and amount = trunc(amount)) not valid;

alter table public.monthly_budgets
  add constraint monthly_budgets_amount_safe_integer
  check (amount between 1 and 9007199254740991 and amount = trunc(amount)) not valid;

commit;
