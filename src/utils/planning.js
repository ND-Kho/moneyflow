import { categoryKey } from "./categories";
import { getRecentMonthKeys, getTodayKey } from "./dates";
import { getTransactionTotals } from "./finance";
import { buildCategoryTotals } from "./statistics";

export function buildCategoryBudgetRows(budgets, transactions) {
  const spent = new Map(buildCategoryTotals(transactions, "expense")
    .map(({ name, value }) => [categoryKey(name), value]));

  return budgets.map((budget) => {
    const used = spent.get(budget.category_key) ?? 0;
    const limit = Number(budget.amount);
    const ratio = used / limit;
    return {
      ...budget, used, limit, remaining: limit - used,
      percent: Math.floor((used * 100) / limit),
      status: ratio >= 1 ? "danger" : ratio >= 0.8 ? "warning" : "safe",
    };
  }).sort((a, b) => b.percent - a.percent || a.category.localeCompare(b.category, "vi"));
}

export function buildMonthlyReview(transactions, month, today = getTodayKey()) {
  const [previousMonth] = getRecentMonthKeys(month, 2);
  const dayLimit = today.startsWith(month) ? today.slice(8) : "31";
  function dateRange(key) {
    const [year, monthNumber] = key.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    return { start: key + "-01", end: key + "-" + String(Math.min(lastDay, Number(dayLimit))).padStart(2, "0") };
  }
  const currentRange = dateRange(month);
  const previousRange = dateRange(previousMonth);
  const current = transactions.filter(({ date }) => date >= currentRange.start && date <= currentRange.end && date <= today);
  const previous = transactions.filter(({ date }) => date >= previousRange.start && date <= previousRange.end);
  const currentCategories = buildCategoryTotals(current, "expense");
  const previousCategories = buildCategoryTotals(previous, "expense");
  const categoryChanges = new Map(previousCategories.map((row) => [
    categoryKey(row.name), { name: row.name, change: -row.value, countChange: -row.count },
  ]));
  for (const row of currentCategories) {
    const key = categoryKey(row.name);
    const before = categoryChanges.get(key);
    categoryChanges.set(key, {
      name: row.name,
      change: row.value + (before?.change ?? 0),
      countChange: row.count + (before?.countChange ?? 0),
    });
  }

  return {
    previousMonth,
    currentRange,
    previousRange,
    dayLimit: today.startsWith(month) ? Number(dayLimit) : null,
    current: getTransactionTotals(current),
    previous: getTransactionTotals(previous),
    hasData: current.length + previous.length > 0,
    categoryChanges: [...categoryChanges.values()]
      .filter(({ change }) => change !== 0)
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.name.localeCompare(b.name, "vi")),
  };
}

export function isReminderDue(rule, today = getTodayKey()) {
  return (rule.remind_on ?? rule.next_due_on) <= today;
}
