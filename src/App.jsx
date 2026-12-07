import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import JournalOverview from "./components/JournalOverview";
import AccountMenu from "./components/AccountMenu";
import "./App.css";

import { supabase } from "./lib/supabase";
import AuthPage from "./components/AuthPage";

import Sidebar from "./components/Sidebar";
import SummaryCard from "./components/SummaryCard";
import TransactionForm from "./components/TransactionForm";
import TransactionFilters from "./components/TransactionFilters";
import TransactionTable from "./components/TransactionTable";
import Brand from "./components/Brand";

import {
  ExpensePieChart,
  MonthlyBarChart,
} from "./components/FinanceCharts";
import {
  formatCurrency,
  formatCurrencyInput,
  getBudgetStatus,
  getTransactionTotals,
  parseCurrencyInput,
  sanitizeCurrencyInput,
} from "./utils/finance";
import {
  buildMonthlyData,
  formatMonthLabel,
  getCurrentMonthKey,
  getMonthKey,
} from "./utils/dates";
import {
  filterTransactions,
  isValidTransaction,
} from "./utils/transactions";

const sectionTitles = { overview: "Tổng quan", transactions: "Giao dịch", statistics: "Thống kê", budget: "Ngân sách" };
const RECEIPTS_BUCKET = "receipts";
const MAX_RECEIPT_SIZE = 5 * 1024 * 1024;
const ALLOWED_RECEIPT_TYPES = ["image/jpeg", "image/png", "image/webp"];

function isValidReceiptFile(file) {
  return (
    !file ||
    (ALLOWED_RECEIPT_TYPES.includes(file.type) &&
      file.size > 0 &&
      file.size <= MAX_RECEIPT_SIZE)
  );
}

function getReceiptExtension(file) {
  const extensions = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };

  return extensions[file.type];
}

async function uploadReceipt(userId, transactionId, file) {
  const extension = getReceiptExtension(file);
  const path = `${userId}/${transactionId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage
    .from(RECEIPTS_BUCKET)
    .upload(path, file, {
      cacheControl: "3600",
      contentType: file.type,
      upsert: false,
    });

  if (error) {
    throw error;
  }

  return path;
}

async function removeReceipt(path) {
  if (!path) {
    return;
  }

  const { error } = await supabase.storage
    .from(RECEIPTS_BUCKET)
    .remove([path]);

  if (error) {
    console.error("Không thể xóa ảnh hóa đơn:", error);
  }
}

async function exportTransactionsToExcel(transactionsToExport, sessionSignal) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("Giao dịch", {
    views: [{ state: "frozen", ySplit: 4, showGridLines: false }],
    pageSetup: {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  workbook.creator = "MoneyFlow";
  workbook.created = new Date();
  workbook.modified = new Date();

  worksheet.mergeCells("A1:G1");
  worksheet.getCell("A1").value = "BÁO CÁO GIAO DỊCH MONEYFLOW";
  worksheet.getCell("A1").font = {
    name: "Arial",
    size: 16,
    bold: true,
    color: { argb: "FFFFFFFF" },
  };
  worksheet.getCell("A1").fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF5662D8" },
  };
  worksheet.getCell("A1").alignment = {
    horizontal: "center",
    vertical: "middle",
  };
  worksheet.getRow(1).height = 30;

  worksheet.mergeCells("A2:G2");
  worksheet.getCell("A2").value =
    `Xuất lúc ${new Intl.DateTimeFormat("vi-VN", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date())} • ${transactionsToExport.length} giao dịch`;
  worksheet.getCell("A2").font = {
    name: "Arial",
    size: 10,
    italic: true,
    color: { argb: "FF667085" },
  };
  worksheet.getCell("A2").alignment = { horizontal: "center" };

  const rows = transactionsToExport.map((transaction) => {
    const [year, month, day] = transaction.date.split("-").map(Number);

    return [
      new Date(year, month - 1, day),
      transaction.type === "income" ? "Khoản thu" : "Khoản chi",
      transaction.title,
      transaction.category,
      Number(transaction.amount),
      transaction.note || "",
      transaction.receipt_path ? "Có" : "Không",
    ];
  });

  worksheet.addTable({
    name: "MoneyFlowTransactions",
    ref: "A4",
    headerRow: true,
    totalsRow: false,
    style: {
      theme: "TableStyleMedium2",
      showRowStripes: true,
      showColumnStripes: false,
    },
    columns: [
      { name: "Ngày", filterButton: true },
      { name: "Loại", filterButton: true },
      { name: "Nội dung", filterButton: true },
      { name: "Danh mục", filterButton: true },
      { name: "Số tiền", filterButton: true },
      { name: "Ghi chú", filterButton: true },
      { name: "Hóa đơn", filterButton: true },
    ],
    rows,
  });

  const columnWidths = [14, 15, 28, 18, 18, 36, 12];
  columnWidths.forEach((width, index) => {
    worksheet.getColumn(index + 1).width = width;
  });

  worksheet.getRow(4).height = 24;
  worksheet.getRow(4).alignment = {
    horizontal: "center",
    vertical: "middle",
  };

  for (let rowNumber = 5; rowNumber < rows.length + 5; rowNumber += 1) {
    worksheet.getCell(`A${rowNumber}`).numFmt = "dd/mm/yyyy";
    worksheet.getCell(`A${rowNumber}`).alignment = { horizontal: "center" };
    worksheet.getCell(`B${rowNumber}`).alignment = { horizontal: "center" };
    worksheet.getCell(`E${rowNumber}`).numFmt = '#,##0 "VND"';
    worksheet.getCell(`E${rowNumber}`).alignment = { horizontal: "right" };
    worksheet.getCell(`F${rowNumber}`).alignment = {
      vertical: "top",
      wrapText: true,
    };
    worksheet.getCell(`G${rowNumber}`).alignment = { horizontal: "center" };
  }

  if (rows.length > 0) {
    const lastRow = rows.length + 4;

    worksheet.addConditionalFormatting({
      ref: `E5:E${lastRow}`,
      rules: [
        {
          type: "expression",
          formulae: ['$B5="Khoản thu"'],
          style: { font: { color: { argb: "FF15803D" } } },
        },
        {
          type: "expression",
          formulae: ['$B5="Khoản chi"'],
          style: { font: { color: { argb: "FFDC2626" } } },
        },
      ],
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  if (sessionSignal.aborted) return;
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const downloadUrl = URL.createObjectURL(blob);
  const downloadLink = document.createElement("a");

  downloadLink.href = downloadUrl;
  downloadLink.download = `moneyflow-${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(downloadLink);
  downloadLink.click();
  downloadLink.remove();
  URL.revokeObjectURL(downloadUrl);
}



function App() {
  const [account, setAccount] = useState(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  useEffect(() => {
    let active = true;
    let ownerId;
    let generation = 0;
    let controller;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      const user = session?.user ?? null;
      if (!controller || ownerId !== user?.id) {
        controller?.abort();
        controller = new AbortController();
        ownerId = user?.id;
        generation += 1;
        setIsPasswordRecovery(false);
      }
      const initialRecovery = event === "INITIAL_SESSION" && (
        window.location.hash.includes("type=recovery") ||
        new URLSearchParams(window.location.search).get("type") === "recovery"
      );
      if (user && (initialRecovery || event === "PASSWORD_RECOVERY")) setIsPasswordRecovery(true);
      setAccount({ user, signal: controller.signal, generation });
    });
    return () => {
      active = false;
      controller?.abort();
      subscription.unsubscribe();
    };
  }, []);

  if (!account) {
    return (
      <main className="loading-screen">
        <div className="loading-card">
          <Brand compact subtitle="" />
          <p>Đang tải MoneyFlow...</p>
        </div>
      </main>
    );
  }

  if (isPasswordRecovery) {
    return (
      <AuthPage
        recoveryMode
        onRecoveryComplete={() => setIsPasswordRecovery(false)}
      />
    );
  }

  if (!account.user) {
    return <AuthPage />;
  }

  return <Dashboard key={account.generation} user={account.user} sessionSignal={account.signal} />;
}

function Dashboard({ user, sessionSignal }) {
  const userId = user.id;
  const monthVersion = useRef(0);
  const [notice, setNotice] = useState(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  function showError(message) {
    setNotice({ message, error: true });
  }

  function showSuccess(message) {
    setNotice({ message, error: false });
  }

 const [transactions, setTransactions] = useState([]);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formMode, setFormMode] = useState("manual");
  const [repeatDraft, setRepeatDraft] = useState(null);
  const [editingTransaction, setEditingTransaction] = useState(null);
  
  const [searchTerm, setSearchTerm] = useState("");
const [typeFilter, setTypeFilter] = useState("all");
const [categoryFilter, setCategoryFilter] = useState("all");
const [startDateFilter, setStartDateFilter] = useState("");
const [endDateFilter, setEndDateFilter] = useState("");
const [isExporting, setIsExporting] = useState(false);
const [isTransactionsLoading, setIsTransactionsLoading] = useState(true);
const [isBudgetLoading, setIsBudgetLoading] = useState(true);

const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthKey);
const [monthlyBudgetLimit, setMonthlyBudgetLimit] = useState(0);
const [budgetInput, setBudgetInput] = useState("");
const [isBudgetSetupRequired, setIsBudgetSetupRequired] = useState(false);

const [activeSection, setActiveSection] = useState("overview");

function handleSidebarNavigate(sectionId) {
  setActiveSection(sectionId);

  window.scrollTo(0, 0);
}

useEffect(() => {
  const controller = new AbortController();
  async function loadTransactions() {
    const { data, error } = await supabase.from("transactions").select("*")
      .eq("user_id", userId).order("transaction_date", { ascending: false })
      .abortSignal(controller.signal);
    if (controller.signal.aborted || sessionSignal.aborted) return;
    if (error) showError("Lỗi kết nối máy chủ, không thể tải giao dịch.");
    else setTransactions(data.map(item => ({ ...item, date: item.transaction_date })));
    setIsTransactionsLoading(false);
  }
  async function checkInitialBudget() {
    const { data, error } = await supabase.from("monthly_budgets").select("id")
      .eq("user_id", userId).limit(1).abortSignal(controller.signal);
    if (controller.signal.aborted || sessionSignal.aborted || error) return;
    setIsBudgetSetupRequired(data.length === 0);
  }
  loadTransactions();
  checkInitialBudget();
  return () => controller.abort();
}, [userId, sessionSignal]);

function changeMonth(month) {
  if (month === selectedMonth) return;
  monthVersion.current += 1;
  setMonthlyBudgetLimit(0);
  setBudgetInput("");
  setIsBudgetLoading(true);
  setSelectedMonth(month);
}

useEffect(() => {
  const controller = new AbortController();
  const version = monthVersion.current;
  async function loadBudget() {
    const { data, error } = await supabase.from("monthly_budgets").select("*")
      .eq("user_id", userId).eq("month_key", selectedMonth)
      .abortSignal(controller.signal).maybeSingle();
    if (sessionSignal.aborted || controller.signal.aborted || version !== monthVersion.current) return;
    if (error) showError("Không thể tải ngân sách tháng.");
    else {
      setMonthlyBudgetLimit(Number(data?.amount ?? 0));
      setBudgetInput(data ? String(Number(data.amount)) : "");
    }
    setIsBudgetLoading(false);
  }
  loadBudget();
  return () => controller.abort();
}, [selectedMonth, userId, sessionSignal]);

async function handleLogout() {
  if (isSigningOut || sessionSignal.aborted) return;
  setIsSigningOut(true);
  try {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) throw error;
  } catch {
    if (!sessionSignal.aborted) showError("Không thể đăng xuất. Vui lòng thử lại.");
  } finally {
    if (!sessionSignal.aborted) setIsSigningOut(false);
  }
}

const availableMonths = useMemo(
  () =>
    [
      ...new Set(
        [
          selectedMonth,
          getCurrentMonthKey(),
          ...transactions.map((transaction) => getMonthKey(transaction.date)),
        ].filter(Boolean)
      ),
    ].sort((firstMonth, secondMonth) =>
      secondMonth.localeCompare(firstMonth)
    ),
  [selectedMonth, transactions]
);

const selectedMonthTransactions = useMemo(
  () =>
    transactions.filter(
      (transaction) => getMonthKey(transaction.date) === selectedMonth
    ),
  [selectedMonth, transactions]
);

const hasDateRange = Boolean(startDateFilter || endDateFilter);
const hasInvalidDateRange = Boolean(
  startDateFilter && endDateFilter && startDateFilter > endDateFilter
);

const dashboardTransactions = useMemo(() => {
  if (!hasDateRange) {
    return selectedMonth
      ? selectedMonthTransactions
      : transactions;
  }

  if (hasInvalidDateRange) {
    return [];
  }

  return transactions.filter(
    (transaction) =>
      (!startDateFilter || transaction.date >= startDateFilter) &&
      (!endDateFilter || transaction.date <= endDateFilter)
  );
}, [
  endDateFilter,
  hasDateRange,
  hasInvalidDateRange,
  selectedMonth,
  selectedMonthTransactions,
  startDateFilter,
  transactions,
]);

const activePeriodLabel = hasDateRange
  ? `${startDateFilter || "đầu kỳ"} đến ${endDateFilter || "hiện tại"}`
  : formatMonthLabel(selectedMonth);

const { income: totalIncome, expense: totalExpense, balance } = useMemo(
  () => getTransactionTotals(dashboardTransactions),
  [dashboardTransactions]
);

const { expense: selectedMonthExpense, income: selectedMonthIncome, balance: selectedMonthBalance } = useMemo(
  () => getTransactionTotals(selectedMonthTransactions),
  [selectedMonthTransactions]
);

const selectedMonthBudgetPercent =
  monthlyBudgetLimit > 0
    ? Math.round((selectedMonthExpense / monthlyBudgetLimit) * 100)
    : 0;
const budgetStatus = getBudgetStatus(selectedMonthBudgetPercent);

const monthlyData = useMemo(
  () => buildMonthlyData(transactions, selectedMonth, 6),
  [selectedMonth, transactions]
);

const expenseCategoryData = useMemo(() => {
  const totalsByCategory = new Map();
  for (const { type, category, amount } of dashboardTransactions) {
    if (type === "expense") {
      totalsByCategory.set(category, (totalsByCategory.get(category) ?? 0) + Number(amount));
    }
  }
  return Array.from(totalsByCategory, ([name, value]) => ({ name, value }));
}, [dashboardTransactions]);

const categories = useMemo(
  () =>
    [
      ...new Set(
        dashboardTransactions.map((transaction) => transaction.category)
      ),
    ].sort((firstCategory, secondCategory) =>
      firstCategory.localeCompare(secondCategory, "vi")
    ),
  [dashboardTransactions]
);

const filteredTransactions = useMemo(
  () =>
    filterTransactions(dashboardTransactions, {
      searchTerm,
      type: typeFilter,
      category: categoryFilter,
    }),
  [categoryFilter, dashboardTransactions, searchTerm, typeFilter]
);

function startTransaction(mode, item = null) {
  setEditingTransaction(null);
  setFormMode(mode);
  setRepeatDraft(item && {
    type: item.type, title: item.title, category: item.category, amount: String(item.amount),
  });
  setIsFormOpen(true);
}

function startScan() {
  flushSync(() => startTransaction("scan"));
  document.getElementById("receipt-file")?.click();
}

function closeForm() {
  setFormMode("manual");
  setRepeatDraft(null);
  setIsFormOpen(false);
  setEditingTransaction(null);
}

async function handleSaveTransaction(transaction) {
  const wasEditing = Boolean(editingTransaction);
  const expenseBeforeSave = selectedMonthExpense;
  const version = monthVersion.current;
  if (sessionSignal.aborted) return false;

  if (!isValidTransaction(transaction)) {
    showError("Dữ liệu giao dịch không hợp lệ. Vui lòng kiểm tra lại.");
    return false;
  }

  if (!isValidReceiptFile(transaction.receiptFile)) {
    showError("Ảnh hóa đơn phải là JPG, PNG hoặc WebP và không vượt quá 5 MB.");
    return false;
  }

  if (editingTransaction) {
    let uploadedReceiptPath = null;

    if (transaction.receiptFile) {
      try {
        uploadedReceiptPath = await uploadReceipt(
          user.id,
          editingTransaction.id,
          transaction.receiptFile
        );
      } catch (uploadError) {
        console.error("Lỗi tải ảnh hóa đơn:", uploadError);
        if (!sessionSignal.aborted) showError(`Tải ảnh hóa đơn thất bại: ${uploadError.message}`);
        return false;
      }
    }

    const nextReceiptPath = uploadedReceiptPath
      ? uploadedReceiptPath
      : transaction.removeReceipt
      ? null
      : editingTransaction.receipt_path || null;
    const { data, error } = await supabase
      .from("transactions")
      .update({
        title: transaction.title,
        note: transaction.note || "",
        category: transaction.category,
        transaction_date: transaction.date,
        amount: Number(transaction.amount),
        type: transaction.type,
        icon: transaction.icon || "💳",
        receipt_path: nextReceiptPath,
        receipt_ocr_confidence:
          transaction.receiptOcrConfidence ?? null,
        receipt_ocr_processed_at:
          transaction.receiptOcrProcessedAt ?? null,
      })
      .eq("id", editingTransaction.id)
      .eq("user_id", user.id)
      .select()
      .single();

    if (error) {
      await removeReceipt(uploadedReceiptPath);
      console.error("Lỗi cập nhật giao dịch:", error);
      if (!sessionSignal.aborted) showError("Lỗi kết nối máy chủ, không thể cập nhật giao dịch.");
      return false;
    }

    if (
      editingTransaction.receipt_path &&
      editingTransaction.receipt_path !== nextReceiptPath
    ) {
      await removeReceipt(editingTransaction.receipt_path);
    }

    const mappedTransaction = {
      ...data,
      date: data.transaction_date,
    };

    setTransactions((currentTransactions) =>
      currentTransactions.map((currentTransaction) =>
        currentTransaction.id === editingTransaction.id
          ? mappedTransaction
          : currentTransaction
      )
    );
  } else {
    const newTransaction = {
      user_id: user.id,
      title: transaction.title,
      note: transaction.note || "",
      category: transaction.category,
      transaction_date: transaction.date,
      amount: Number(transaction.amount),
      type: transaction.type,
      icon: transaction.icon || "💳",
      receipt_ocr_confidence:
        transaction.receiptOcrConfidence ?? null,
      receipt_ocr_processed_at:
        transaction.receiptOcrProcessedAt ?? null,
    };

    const { data, error } = await supabase
      .from("transactions")
      .insert(newTransaction)
      .select()
      .single();

    if (error) {
      console.error("Lỗi thêm giao dịch:", error);
      if (!sessionSignal.aborted) showError("Lỗi kết nối máy chủ, không thể thêm giao dịch.");
      return false;
    }

    let savedTransaction = data;

    if (transaction.receiptFile) {
      let uploadedReceiptPath = null;

      try {
        uploadedReceiptPath = await uploadReceipt(
          user.id,
          data.id,
          transaction.receiptFile
        );

        const { data: transactionWithReceipt, error: receiptUpdateError } =
          await supabase
            .from("transactions")
            .update({ receipt_path: uploadedReceiptPath })
            .eq("id", data.id)
            .eq("user_id", user.id)
            .select()
            .single();

        if (receiptUpdateError) {
          throw receiptUpdateError;
        }

        savedTransaction = transactionWithReceipt;
      } catch (receiptError) {
        await removeReceipt(uploadedReceiptPath);
        await supabase
          .from("transactions")
          .delete()
          .eq("id", data.id)
          .eq("user_id", user.id);
        console.error("Lỗi lưu ảnh hóa đơn:", receiptError);
        if (!sessionSignal.aborted) showError(`Lưu ảnh hóa đơn thất bại: ${receiptError.message}`);
        return false;
      }
    }

    const mappedTransaction = {
      ...savedTransaction,
      date: savedTransaction.transaction_date,
    };

    setTransactions((currentTransactions) => [
      mappedTransaction,
      ...currentTransactions,
    ]);
  }

  if (sessionSignal.aborted) return false;
  let expenseAfterSave = expenseBeforeSave;

  if (
    editingTransaction?.type === "expense" &&
    getMonthKey(editingTransaction.date) === selectedMonth
  ) {
    expenseAfterSave -= Number(editingTransaction.amount);
  }

  if (transaction.type === "expense" && getMonthKey(transaction.date) === selectedMonth) {
    expenseAfterSave += Number(transaction.amount);
  }

  closeForm();
  showSuccess(wasEditing ? "Đã cập nhật giao dịch." : "Đã lưu giao dịch.");

  if (
    version === monthVersion.current && monthlyBudgetLimit > 0 &&
    expenseBeforeSave < monthlyBudgetLimit &&
    expenseAfterSave >= monthlyBudgetLimit
  ) {
    showError("Đã lưu giao dịch. Chi tiêu đã chạm hoặc vượt ngân sách tháng.");
  }
  return true;
}

function handleEditTransaction(transaction) {
  setFormMode("manual");
  setRepeatDraft(null);
  setEditingTransaction(transaction);
  setIsFormOpen(true);
}

async function handleDeleteTransaction(id) {
  if (sessionSignal.aborted) return;

  const transactionToDelete = transactions.find(
    (transaction) => transaction.id === id
  );

  const { error } = await supabase
    .from("transactions")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    console.error("Lỗi xóa giao dịch:", error.message);
    if (!sessionSignal.aborted) showError("Lỗi kết nối máy chủ, không thể xóa giao dịch.");
    return;
  }

  await removeReceipt(transactionToDelete?.receipt_path);

  setTransactions((currentTransactions) =>
    currentTransactions.filter(
      (transaction) => transaction.id !== id
    )
  );
  if (sessionSignal.aborted) return;
  showSuccess("Đã xóa giao dịch khỏi đám mây.");
}

async function handleViewReceipt(path) {
  const { data, error } = await supabase.storage
    .from(RECEIPTS_BUCKET)
    .createSignedUrl(path, 60);

  if (sessionSignal.aborted) return;
  if (error) {
    console.error("Lỗi mở ảnh hóa đơn:", error);
    showError("Không thể mở ảnh hóa đơn. Vui lòng thử lại.");
    return;
  }

  let signedUrl;
  try {
    signedUrl = new URL(data.signedUrl);
  } catch {
    showError("Liên kết hóa đơn không hợp lệ.");
    return;
  }
  const storageOrigin = new URL(import.meta.env.VITE_SUPABASE_URL).origin;
  if (signedUrl.origin !== storageOrigin ||
      !signedUrl.pathname.startsWith(`/storage/v1/object/sign/${RECEIPTS_BUCKET}/`)) {
    showError("Liên kết hóa đơn không hợp lệ.");
    return;
  }
  const receiptLink = document.createElement("a");
  receiptLink.href = signedUrl.href;
  receiptLink.target = "_blank";
  receiptLink.rel = "noopener noreferrer";
  receiptLink.click();
}

function resetFilters() {
  setSearchTerm("");
  setTypeFilter("all");
  setCategoryFilter("all");
  setStartDateFilter("");
  setEndDateFilter("");
}

async function handleExportTransactions() {
  if (filteredTransactions.length === 0 || isExporting) {
    return;
  }

  setIsExporting(true);

  try {
    await exportTransactionsToExcel(filteredTransactions, sessionSignal);
  } catch (error) {
    console.error("Lỗi xuất Excel:", error);
    if (!sessionSignal.aborted) showError("Không thể xuất file Excel. Vui lòng thử lại.");
  } finally {
    setIsExporting(false);
  }
}

async function handleSaveBudget() {
  const version = monthVersion.current;
  if (isBudgetLoading || sessionSignal.aborted) return;
  const budgetAmount = parseCurrencyInput(budgetInput);

  if (!selectedMonth) {
    showError("Bạn cần chọn tháng trước khi lưu ngân sách.");
    return;
  }

  if (!Number.isSafeInteger(budgetAmount) || budgetAmount <= 0) {
    showError("Ngân sách phải là số nguyên dương hợp lệ.");
    return;
  }

  const { data, error } = await supabase
    .from("monthly_budgets")
    .upsert(
      {
        user_id: user.id,
        month_key: selectedMonth,
        amount: budgetAmount,
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: "user_id,month_key",
      }
    )
    .select()
    .single();

  if (sessionSignal.aborted || version !== monthVersion.current) return;
  if (error) {
    console.error("Lỗi lưu ngân sách:", error);
    showError("Lỗi kết nối máy chủ, không thể lưu ngân sách.");
    return;
  }

  setMonthlyBudgetLimit(Number(data.amount));
  setBudgetInput(String(Number(data.amount)));
  setIsBudgetSetupRequired(false);
  showSuccess("Đã lưu ngân sách tháng lên đám mây.");
}

  return (
    <div className="app-layout">
<Sidebar
  onNavigate={handleSidebarNavigate}
  activeSection={activeSection}
/>

      <main className="main-content">
        <header className="journal-head">
          <Brand className="journal-mobile-brand" subtitle="" />
          <h1 className="journal-page-title">{sectionTitles[activeSection]}</h1>
          <AccountMenu email={user.email} onLogout={handleLogout} isSigningOut={isSigningOut} />
        </header>
        <div className="journal-toolbar">
<select
  className="month-button"
  aria-label="Chọn tháng tổng quan"
  value={selectedMonth}
  onChange={(event) => changeMonth(event.target.value)}
>
  {availableMonths.length === 0 ? (
    <option value="">Chưa có dữ liệu</option>
  ) : (
    availableMonths.map((monthKey) => (
      <option key={monthKey} value={monthKey}>
        {formatMonthLabel(monthKey)}
      </option>
    ))
  )}
</select>

          {activeSection !== "overview" && <button type="button" className="primary-button" onClick={() => startTransaction("manual")}>+ Thêm giao dịch</button>}
        </div>
        {notice && (
          <div className={notice.error ? "dashboard-notice is-error" : "dashboard-notice"}>
            <p role={notice.error ? "alert" : "status"}>{notice.message}</p>
            <button type="button" aria-label="Đóng thông báo" onClick={() => setNotice(null)}>×</button>
          </div>
        )}
        {activeSection === "overview" && (
          <JournalOverview transactions={selectedMonthTransactions} expense={selectedMonthExpense}
            income={selectedMonthIncome} balance={selectedMonthBalance}
            limit={monthlyBudgetLimit} percent={selectedMonthBudgetPercent}
            loading={isTransactionsLoading} budgetLoading={isBudgetLoading}
            onBudget={() => handleSidebarNavigate("budget")} onScan={startScan}
            onManual={() => startTransaction("manual")}
            onRepeat={(item) => startTransaction("repeat", item)}
            onShowAll={() => handleSidebarNavigate("transactions")} />
        )}
        {activeSection === "statistics" && <>
        {isTransactionsLoading ? (
          <section className="summary-grid" aria-label="Đang tải tổng quan">
            {Array.from({ length: 3 }, (_, index) => (
              <article className="summary-card summary-skeleton" key={index}>
                <div className="skeleton-block skeleton-label"></div>
                <div className="skeleton-block skeleton-value"></div>
                <div className="skeleton-block skeleton-description"></div>
              </article>
            ))}
          </section>
        ) : <section className="summary-grid">
          <SummaryCard
  title="Tổng thu nhập"
  value={formatCurrency(totalIncome)}
  description={`Thu nhập trong ${activePeriodLabel}`}
  type="income"
/>

<SummaryCard
  title="Tổng chi tiêu"
  value={formatCurrency(totalExpense)}
  description={`Chi tiêu trong ${activePeriodLabel}`}
  type="expense"
/>

<SummaryCard
  title="Số dư hiện tại"
  value={formatCurrency(balance)}
  description={`Thu nhập trừ chi tiêu trong ${activePeriodLabel}`}
  type="balance"
/>
        </section>}

          <MonthlyBarChart data={monthlyData} isLoading={isTransactionsLoading} />
          <ExpensePieChart data={expenseCategoryData} />
        </>}
        {activeSection === "budget" && (
          <article id="budget" className="panel budget-panel">
            {isBudgetLoading && <div className="budget-loading-overlay" aria-label="Đang tải ngân sách">
              <div className="skeleton-block"></div>
              <div className="skeleton-block"></div>
              <div className="skeleton-block"></div>
            </div>}
            <div className="panel-header">
              <div>
                <h2>Ngân sách tháng</h2>
                <p>Kiểm soát giới hạn chi tiêu</p>
              </div>
            </div>

            <div className="budget-content">
              <strong>{formatCurrency(selectedMonthExpense)}</strong>
<span>
  {monthlyBudgetLimit > 0
    ? `trên ngân sách ${formatCurrency(monthlyBudgetLimit)}`
    : "Chưa thiết lập ngân sách cho tháng này"}
</span>
<div className="budget-editor">
	  <input
	    type="text"
	    inputMode="numeric"
	    value={formatCurrencyInput(budgetInput)}
	    onChange={(event) =>
        setBudgetInput(sanitizeCurrencyInput(event.target.value))
      }
	    placeholder="Ví dụ: 10.000.000"
      aria-label="Ngân sách tháng"
	  />

  <button type="button" disabled={isBudgetLoading} onClick={handleSaveBudget}>
    Lưu ngân sách
  </button>
</div>
              <div
                className="progress-track"
                role="progressbar"
                aria-label="Mức sử dụng ngân sách tháng"
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={Math.min(selectedMonthBudgetPercent, 100)}
                aria-valuetext={`${selectedMonthBudgetPercent}% ngân sách đã sử dụng`}
              >
                <div
                  className={`progress-value ${budgetStatus.className}`}
                  style={{
                    width: `${Math.min(selectedMonthBudgetPercent, 100)}%`,
                  }}
                ></div>
              </div>

              {monthlyBudgetLimit > 0 && <div className={`budget-status ${budgetStatus.className}`}>
  <strong>{budgetStatus.label}</strong>
  <p>{budgetStatus.message}</p>
</div>}

{monthlyBudgetLimit > 0 && <p>
  Bạn đã sử dụng {selectedMonthBudgetPercent}% ngân sách trong{" "}
  {formatMonthLabel(selectedMonth)}.
</p>}
            </div>
          </article>
        )}
        {activeSection === "transactions" && <section id="transactions">
  <TransactionFilters
    searchTerm={searchTerm}
    typeFilter={typeFilter}
    categoryFilter={categoryFilter}
    startDate={startDateFilter}
    endDate={endDateFilter}
    hasInvalidDateRange={hasInvalidDateRange}
    categories={categories}
    resultCount={filteredTransactions.length}
    onSearchChange={setSearchTerm}
    onTypeChange={setTypeFilter}
    onCategoryChange={setCategoryFilter}
    onStartDateChange={setStartDateFilter}
    onEndDateChange={setEndDateFilter}
    onReset={resetFilters}
  />

  <TransactionTable
    transactions={filteredTransactions}
    onRepeat={(item) => startTransaction("repeat", item)}
    onEdit={handleEditTransaction}
    onDelete={handleDeleteTransaction}
    onViewReceipt={handleViewReceipt}
    onExport={handleExportTransactions}
    isExporting={isExporting}
    isLoading={isTransactionsLoading}
  />
</section>}
      </main>

      {isFormOpen && (
  <TransactionForm
    mode={formMode}
    draft={repeatDraft}
    initialTransaction={editingTransaction}
    onClose={closeForm}
    onSubmit={handleSaveTransaction}
  />
)}

      {isBudgetSetupRequired && (
        <div className="modal-backdrop budget-setup-backdrop">
          <section className="budget-setup-modal" role="dialog" aria-modal="true" aria-labelledby="budget-setup-title">
            <div className="budget-setup-icon">◎</div>
            <p className="page-label">THIẾT LẬP BAN ĐẦU</p>
            <h2 id="budget-setup-title">Ngân sách tháng của bạn là bao nhiêu?</h2>
            <p>Nhập giới hạn chi tiêu mong muốn cho {formatMonthLabel(selectedMonth)}. Bạn có thể thay đổi lại sau.</p>
            <label>
              Ngân sách (VND)
              <input
                type="text"
                inputMode="numeric"
                autoFocus
                value={formatCurrencyInput(budgetInput)}
                onChange={(event) =>
                  setBudgetInput(sanitizeCurrencyInput(event.target.value))
                }
                placeholder="Ví dụ: 5.000.000"
              />
            </label>
            <button className="primary-button" type="button" disabled={isBudgetLoading} onClick={handleSaveBudget}>
              Bắt đầu sử dụng MoneyFlow
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

export default App;
