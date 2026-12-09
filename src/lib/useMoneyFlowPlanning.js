import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export function useCategoryBudgets(userId, month, sessionSignal) {
  const [snapshot, setSnapshot] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const { data, error } = await supabase.from("monthly_category_budgets").select("*")
        .eq("user_id", userId).eq("month_key", month).abortSignal(controller.signal);
      if (controller.signal.aborted || sessionSignal.aborted) return;
      setSnapshot({ month, attempt, rows: data ?? [], error: Boolean(error) });
    }
    void load();
    return () => controller.abort();
  }, [attempt, month, sessionSignal, userId]);

  const ready = snapshot?.month === month && snapshot.attempt === attempt;

  function updateRows(categoryKey, row) {
    if (sessionSignal.aborted) return;
    setSnapshot((current) => {
      if (current?.month !== month) return current;
      const rows = current.rows.filter((budget) => budget.category_key !== categoryKey);
      return { ...current, rows: row ? [...rows, row] : rows };
    });
  }

  async function save(row) {
    const { data, error } = await supabase.from("monthly_category_budgets")
      .upsert({ ...row, user_id: userId, month_key: month }, { onConflict: "user_id,month_key,category_key" })
      .select().single();
    if (error) throw error;
    updateRows(row.category_key, data);
  }

  async function remove(key) {
    const { error } = await supabase.from("monthly_category_budgets").delete()
      .eq("user_id", userId).eq("month_key", month).eq("category_key", key);
    if (error) throw error;
    updateRows(key, null);
  }

  return {
    rows: ready ? snapshot.rows : [],
    loading: !ready,
    failed: ready && snapshot.error,
    retry: () => setAttempt((value) => value + 1),
    save,
    remove,
  };
}

export function useRecurringRules(userId, sessionSignal) {
  const [state, setState] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const { data, error } = await supabase.from("recurring_rules").select("*")
        .eq("user_id", userId).eq("archived", false).order("next_due_on")
        .abortSignal(controller.signal);
      if (controller.signal.aborted || sessionSignal.aborted) return;
      setState({ rules: data ?? [], error: Boolean(error) });
    }
    void load();
    return () => controller.abort();
  }, [attempt, sessionSignal, userId]);

  function retry() {
    setAttempt((value) => value + 1);
  }

  function updateRule(rule) {
    if (sessionSignal.aborted) return;
    setState((current) => {
      const remaining = (current?.rules ?? []).filter(({ id }) => id !== rule.id);
      const rules = rule.archived ? remaining : [...remaining, rule];
      return { rules: rules.sort((a, b) => a.next_due_on.localeCompare(b.next_due_on)), error: false };
    });
  }

  async function save(changes, existing) {
    const table = supabase.from("recurring_rules");
    const query = existing
      ? table.update(changes).eq("user_id", userId).eq("id", existing.id)
        .eq("next_due_on", existing.next_due_on).eq("archived", false)
      : table.insert({ ...changes, user_id: userId });

    const { data, error } = await query.select().single();
    if (error) {
      if (error.code === "PGRST116" && !sessionSignal.aborted) retry();
      throw error;
    }
    updateRule(data);
  }

  async function resolve(rule, action, fields = {}) {
    const { data, error } = await supabase.rpc("resolve_moneyflow_reminder", {
      p_rule_id: rule.id, p_due_on: rule.next_due_on, p_action: action, ...fields,
    });
    if (error) {
      if (error.code === "P0001" && !sessionSignal.aborted) retry();
      throw error;
    }
    updateRule(data.rule);
    return data.transaction;
  }

  return {
    rules: state?.rules ?? [], loading: state === null, failed: Boolean(state?.error), retry, save, resolve,
  };
}
