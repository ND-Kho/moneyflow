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
