export const MAX_CATEGORY_LENGTH = 60;

export const expenseCategories = [
  "Ăn uống",
  "Di chuyển",
  "Học tập",
  "Giải trí",
  "Mua sắm",
  "Hóa đơn",
  "Khác",
];

export const incomeCategories = [
  "Lương",
  "Làm thêm",
  "Thưởng",
  "Quà tặng",
  "Khác",
];

export function cleanCategory(value) {
  return String(value ?? "").trim().normalize("NFC").replace(/\s+/g, " ");
}

export function categoryKey(value) {
  return cleanCategory(value).toLocaleLowerCase("vi-VN");
}

export function buildTransactionCategories(transactions) {
  const standardCategories = { expense: expenseCategories, income: incomeCategories };
  const byType = {
    expense: new Map(expenseCategories.map((name) => [categoryKey(name), name])),
    income: new Map(incomeCategories.map((name) => [categoryKey(name), name])),
  };

  for (const { type, category } of transactions) {
    if (type !== "expense" && type !== "income") continue;
    const name = cleanCategory(category);
    const key = categoryKey(name);
    if (key && name.length <= MAX_CATEGORY_LENGTH && !byType[type].has(key)) {
      byType[type].set(key, name);
    }
  }

  return Object.fromEntries(Object.entries(standardCategories).map(([type, standard]) => {
    const custom = [...byType[type].values()].slice(standard.length);
    custom.sort((first, second) => first.localeCompare(second, "vi"));
    return [type, [...standard.slice(0, -1), ...custom, "Khác"]];
  }));
}
