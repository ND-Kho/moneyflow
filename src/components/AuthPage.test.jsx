import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { supabase } from "../lib/supabase";
import AuthPage from "./AuthPage";

vi.mock("../lib/supabase", () => ({
  supabase: { auth: { signUp: vi.fn() } },
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("submits registration only after the password confirmation matches", async () => {
  supabase.auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
  render(<AuthPage />);
  fireEvent.click(screen.getByRole("button", { name: "Đăng ký ngay" }));
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "user@example.test" } });
  fireEvent.change(screen.getByLabelText("Mật khẩu", { exact: true }), { target: { value: "example-password" } });
  fireEvent.change(screen.getByLabelText("Nhập lại mật khẩu"), { target: { value: "different-password" } });
  const submit = screen.getByRole("button", { name: "Tạo tài khoản" });
  fireEvent.click(submit);

  expect(screen.getByRole("alert")).toHaveTextContent("Mật khẩu xác nhận không khớp.");
  expect(supabase.auth.signUp).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText("Nhập lại mật khẩu"), { target: { value: "example-password" } });
  fireEvent.click(submit);
  expect(await screen.findByRole("status")).toHaveTextContent("Kiểm tra email để xác nhận tài khoản.");
  expect(supabase.auth.signUp).toHaveBeenCalledExactlyOnceWith({
    email: "user@example.test",
    password: "example-password",
  });
});
