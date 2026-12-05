import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import { supabase } from "./lib/supabase";
import { getCurrentMonthKey, getTodayKey } from "./utils/dates";

vi.mock("./lib/supabase", () => ({
  supabase: { auth: { onAuthStateChange: vi.fn() }, from: vi.fn() },
}));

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
      limit() { return this; },
      abortSignal(signal) { request.signal = signal; return this; },
      maybeSingle() { return promise; },
      then: promise.then.bind(promise),
    };
    return query;
  });
});
afterEach(cleanup);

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
  expect(requests).toHaveLength(3);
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
