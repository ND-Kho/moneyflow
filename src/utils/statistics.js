import { categoryKey, cleanCategory } from "./categories";
import { getRecentMonthKeys, getTodayKey, isValidDate } from "./dates";
import { getTransactionTotals } from "./finance";

export const statisticPeriods = [
  { id: "recent-days", label: "7 ngày gần nhất" },
  { id: "current-week", label: "Tuần này" },
  { id: "month-weeks", label: "Các tuần trong tháng" },
  { id: "recent-weeks", label: "4 tuần gần nhất" },
  { id: "recent-months", label: "6 tháng gần nhất" },
];

const dayNames = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const dayOfWeek = (day) => new Date(day + "T00:00:00Z").getUTCDay();

function moveDay(key, days) {
  const day = new Date(key + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

function lastDayOfMonth(month) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
}

export function formatReportDay(day, includeYear = false) {
  const [year, month, date] = day.split("-");
  return includeYear ? `${date}/${month}/${year}` : `${date}/${month}`;
}

function dayBuckets(start) {
  return Array.from({ length: 7 }, (_, index) => {
    const day = moveDay(start, index);
    return { start: day, end: day, label: `${dayNames[dayOfWeek(day)]} ${formatReportDay(day)}` };
  });
}

function weekBucket(start, end) {
  return { start, end, label: `${formatReportDay(start)}–${formatReportDay(end)}` };
}

export function buildReport(transactions, period, month, today = getTodayKey()) {
  let buckets;

  switch (period) {
    case "current-week":
      buckets = dayBuckets(moveDay(today, -((dayOfWeek(today) + 6) % 7)));
      break;
    case "month-weeks": {
      const end = lastDayOfMonth(month);
      buckets = [];
      for (let start = month + "-01"; start <= end;) {
        const sunday = moveDay(start, (7 - dayOfWeek(start)) % 7);
        const limit = sunday < end ? sunday : end;
        buckets.push(weekBucket(start, limit));
        start = moveDay(limit, 1);
      }
      break;
    }
    case "recent-weeks":
      buckets = Array.from({ length: 4 }, (_, index) => {
        const end = moveDay(today, (index - 3) * 7);
        return weekBucket(moveDay(end, -6), end);
      });
      break;
    case "recent-months":
      buckets = getRecentMonthKeys(month).map((key) => ({
        start: key + "-01", end: lastDayOfMonth(key), label: `T${key.slice(5)}/${key.slice(0, 4)}`,
      }));
      break;
    default:
      buckets = dayBuckets(moveDay(today, -6));
  }

  const start = buckets[0].start;
  const end = buckets[buckets.length - 1].end;
  const inPeriod = transactions.filter(({ date }) => isValidDate(date) && date >= start && date <= end && date <= today);
  return {
    start,
    end,
    transactions: inPeriod,
    totals: getTransactionTotals(inPeriod),
    rows: buckets.map((bucket) => ({
      ...bucket,
      ...getTransactionTotals(inPeriod.filter(({ date }) => date >= bucket.start && date <= bucket.end)),
    })),
  };
}

export function buildCategoryTotals(transactions, reportType) {
  const categories = new Map();
  for (const { type, category, amount } of transactions) {
    if (type !== reportType) continue;
    const name = cleanCategory(category) || "Khác";
    const key = categoryKey(name);
    const row = categories.get(key) ?? { name, value: 0, count: 0 };
    row.value += Number(amount) || 0;
    row.count += 1;
    categories.set(key, row);
  }
  return [...categories.values()].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "vi"));
}
