import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import { supabase } from "./lib/supabase";
import { formatMonthLabel, getCurrentMonthKey, getTodayKey } from "./utils/dates";

vi.mock("./lib/supabase", () => ({
  supabase: { auth: { onAuthStateChange: vi.fn() }, from: vi.fn(), rpc: vi.fn() },
}));

vi.mock("./components/FinanceCharts", () => ({ CashflowBarChart: () => null, CategoryPieChart: () => null }));

let emit;
let requests;
const today = getTodayKey();
const month = getCurrentMonthKey();
const previous = new Date();
previous.setDate(1);
previous.setMonth(previous.getMonth() - 1);
const previousMonth = getCurrentMonthKey(previous);

function transaction(title, date = today) {
  return { id: title, title, transaction_date: date, amount: 1000, type: "expense", category: "Ăn uống" };
}

function auth(event, id) {
  act(() => emit(event, id ? { user: { id, email: id + "@example.test" } } : null));
}

async function respond(owner, table, kind, data) {
  const request = requests.find(r => r.owner === owner && r.table === table && r.kind === kind && !r.done);
  expect(request).toBeDefined();
  request.done = true;
  await act(async () => request.resolve({ data, error: null }));
}

beforeEach(() => {
  requests = [];
  supabase.rpc.mockReset();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  supabase.auth.onAuthStateChange.mockImplementation(callback => {
    emit = callback;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  supabase.from.mockImplementation(table => {
    const request = { table };
    requests.push(request);
    // Deliberately allow even an aborted read to finish after the next session.
    const promise = new Promise(resolve => { request.resolve = resolve; });
    const query = {
      select(columns) { request.kind = columns; return this; },
      eq(field, value) {
        if (field === "user_id") request.owner = value;
        if (field === "month_key") request.kind = value;
        return this;
      },
      order() { return this; },
      range() { return this; },
      limit() { return this; },
      abortSignal(signal) { request.signal = signal; return this; },
      maybeSingle() { return promise; },
      then: promise.then.bind(promise),
    };
    return query;
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

it("discards late rows, budget and setup responses from the previous account", async () => {
  render(<App />);
  auth("INITIAL_SESSION", "A");
  auth("SIGNED_IN", "B");
  await respond("B", "transactions", "*", [transaction("Khoản của B")]);
  await respond("B", "monthly_budgets", month, { amount: 5000 });
  await respond("B", "monthly_budgets", "id", [{ id: 1 }]);
  await respond("A", "transactions", "*", [transaction("Khoản của A")]);
  await respond("A", "monthly_budgets", month, { amount: 90000 });
  await respond("A", "monthly_budgets", "id", []);
  expect(screen.getByText("Khoản của B")).toBeVisible();
  expect(screen.queryByText("Khoản của A")).toBeNull();
  expect(screen.getByRole("button", { name: /Còn 4\.000/ })).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(requests.filter(r => r.owner === "A").every(r => r.signal.aborted)).toBe(true);
});

it("preserves a draft on token refresh and clears it on an account switch", () => {
  render(<App />);
  auth("INITIAL_SESSION", "A");
  fireEvent.click(screen.getByRole("button", { name: "Nhập tay" }));
  const title = screen.getByRole("textbox", { name: /Nội dung giao dịch/ });
  fireEvent.change(title, { target: { value: "Riêng của A" } });
  auth("TOKEN_REFRESHED", "A");
  expect(title).toHaveValue("Riêng của A");
  expect(requests).toHaveLength(5);
  auth("SIGNED_OUT", null);
  auth("SIGNED_IN", "B");
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Nhập tay" }));
  expect(screen.getByRole("textbox", { name: /Nội dung giao dịch/ })).toHaveValue("");
});

it("keeps the selected month's budget when the earlier read finishes last", async () => {
  render(<App />);
  auth("INITIAL_SESSION", "A");
  await respond("A", "transactions", "*", [transaction("Tháng trước", previousMonth + "-01")]);
  fireEvent.change(screen.getByLabelText("Chọn tháng tổng quan"), { target: { value: previousMonth } });
  await respond("A", "monthly_budgets", previousMonth, { amount: 8000 });
  await respond("A", "monthly_budgets", month, { amount: 50000 });
  expect(screen.getByRole("button", { name: /Còn 7\.000/ })).toBeVisible();
});

it("only records a recurring draft after confirmation and then updates the category budget", async () => {
  const rule = {
    id: "rent", title: "Tiền trọ", category: "Nhà ở", amount: 900_000, type: "expense", next_due_on: today,
  };
  const saved = { ...transaction("Tiền trọ"), id: "saved-rent", amount: 900_000, category: "Nhà ở" };
  const nextMonth = new Date();
  nextMonth.setDate(1);
  nextMonth.setMonth(nextMonth.getMonth() + 1);
  supabase.rpc.mockResolvedValue({
    data: { transaction: saved, rule: { ...rule, next_due_on: getCurrentMonthKey(nextMonth) + "-05" } },
    error: null,
  });

  render(<App />);
  auth("INITIAL_SESSION", "A");
  await respond("A", "transactions", "*", []);
  await respond("A", "monthly_budgets", month, { amount: 5_000_000 });
  await respond("A", "monthly_budgets", "id", [{ id: 1 }]);
  await respond("A", "monthly_category_budgets", month, [
    { category: "Nhà ở", category_key: "nhà ở", amount: 1_000_000 },
  ]);
  await respond("A", "recurring_rules", "*", [rule]);

  fireEvent.click(screen.getByRole("button", { name: /Khoản định kỳ · 1 đến hạn/ }));
  fireEvent.click(screen.getByRole("button", { name: "Ghi nhận đã trả" }));
  expect(screen.getByRole("textbox", { name: "Nội dung giao dịch" })).toHaveValue("Tiền trọ");
  expect(screen.getByRole("textbox", { name: /Số tiền/ })).toHaveValue("900.000");
  expect(supabase.rpc).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Xác nhận và lưu" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith("resolve_moneyflow_reminder", expect.objectContaining({
    p_rule_id: "rent", p_due_on: today, p_amount: 900_000, p_category: "Nhà ở", p_action: "save",
  }));
  expect(screen.getByRole("alert")).toHaveTextContent("Nhà ở đã dùng ít nhất 80% giới hạn.");
  fireEvent.click(screen.getByRole("button", { name: "Tổng quan" }));
  expect(screen.getByRole("button", { name: "1 danh mục đã dùng từ 80% giới hạn" })).toBeVisible();
  expect(screen.getByText("Tiền trọ")).toBeVisible();
});

it("opens release history, sends users to the new feature and remembers which account saw the update", async () => {
  render(<App />);
  auth("INITIAL_SESSION", "A");
  const trigger = screen.getByRole("button", { name: /Có gì mới, có cập nhật chưa xem/ });
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(trigger);

  const panel = screen.getByRole("region", { name: "Có gì mới" });
  expect(panel).toHaveTextContent("Lên kế hoạch thu chi");
  expect(panel).toHaveTextContent("Canh khung quét trên điện thoại");
  expect(screen.getByRole("button", { name: "Đóng mục Có gì mới" })).toHaveFocus();
  fireEvent.keyDown(screen.getByRole("button", { name: "Đóng mục Có gì mới" }), { key: "Escape" });
  expect(screen.queryByRole("region", { name: "Có gì mới" })).toBeNull();
  expect(trigger).toHaveFocus();

  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole("button", { name: "Mở Ngân sách" }));
  expect(screen.queryByRole("region", { name: "Có gì mới" })).toBeNull();
  await waitFor(() => expect(screen.getByRole("heading", { name: "Ngân sách theo danh mục" })).toHaveFocus());
  auth("SIGNED_IN", "B");
  expect(screen.getByRole("button", { name: /Có gì mới, có cập nhật chưa xem/ })).toBeVisible();
  auth("SIGNED_IN", "A");
  expect(screen.getByRole("button", { name: "Có gì mới", exact: true })).toBeVisible();
});

it("keeps release notes readable if browser storage is unavailable", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("Storage blocked", "SecurityError");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Storage blocked", "SecurityError");
  });
  render(<App />);
  auth("INITIAL_SESSION", "A");
  fireEvent.click(screen.getByRole("button", { name: /Có gì mới, có cập nhật chưa xem/ }));
  expect(screen.getByRole("region", { name: "Có gì mới" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Có gì mới", exact: true })).toHaveAttribute("aria-expanded", "true");
});

it("opens the matching expense period from monthly review and combines amount and receipt filters", async () => {
  render(<App />);
  auth("INITIAL_SESSION", "A");
  await respond("A", "transactions", "*", [
    { ...transaction("Quán tháng trước", previousMonth + "-01"), category: "ĂN UỐNG", amount: 500, receipt_path: "A/receipt.png" },
    transaction("Bữa trưa tháng này"),
    { ...transaction("Quán chưa có hóa đơn", previousMonth + "-01"), amount: 100 },
    { ...transaction("Khoản thu tháng trước", previousMonth + "-01"), type: "income" },
  ]);
  await respond("A", "monthly_budgets", "id", [{ id: 1 }]);

  fireEvent.click(screen.getByRole("button", { name: "Thống kê" }));
  fireEvent.click(screen.getByRole("button", { name: `Xem Ăn uống · ${formatMonthLabel(previousMonth)}` }));
  expect(screen.getByText("Quán tháng trước")).toBeVisible();
  expect(screen.queryByText("Bữa trưa tháng này")).toBeNull();
  expect(screen.queryByText("Khoản thu tháng trước")).toBeNull();

  expect(screen.getByText("Quán chưa có hóa đơn")).toBeVisible();
  fireEvent.click(screen.getByLabelText("Chỉ giao dịch có hóa đơn"));
  expect(screen.queryByText("Quán chưa có hóa đơn")).toBeNull();
  fireEvent.change(screen.getByLabelText("Số tiền từ"), { target: { value: "600" } });
  expect(screen.queryByText("Quán tháng trước")).toBeNull();

  fireEvent.change(screen.getByLabelText("Số tiền đến"), { target: { value: "500" } });
  expect(screen.getByRole("alert")).toHaveTextContent("Nhập khoảng tiền hợp lệ");
  fireEvent.change(screen.getByLabelText("Số tiền từ"), { target: { value: "500" } });
  expect(screen.getByRole("button", { name: "Xem hóa đơn của Quán tháng trước" })).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  expect(screen.getByText("Bữa trưa tháng này")).toBeVisible();
  expect(screen.getByLabelText("Chỉ giao dịch có hóa đơn")).not.toBeChecked();
});
