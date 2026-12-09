import { formatCurrencyInput, sanitizeCurrencyInput } from "../utils/finance";

function TransactionFilters({
  searchTerm,
  typeFilter,
  categoryFilter,
  startDate,
  endDate,
  hasInvalidDateRange,
  amountFilter,
  hasInvalidAmountRange,
  onAmountChange,
  onReceiptOnlyChange,
  categories,
  resultCount,
  onSearchChange,
  onTypeChange,
  onCategoryChange,
  onStartDateChange,
  onEndDateChange,
  onReset,
}) {
  const hasActiveFilters =
    searchTerm ||
    typeFilter !== "all" ||
    categoryFilter !== "all" ||
    startDate ||
    endDate || amountFilter.min || amountFilter.max || amountFilter.receiptOnly;

  return (
    <section className="panel filter-panel" aria-labelledby="transaction-filter-title">
      <div className="filter-heading">
        <div>
          <h2 id="transaction-filter-title" tabIndex={-1}>Tìm kiếm và lọc giao dịch</h2>
          <p>
            Tìm thấy <strong>{resultCount}</strong> giao dịch phù hợp
          </p>
        </div>

        {hasActiveFilters && (
          <button
            className="reset-filter-button"
            type="button"
            onClick={onReset}
          >
            Xóa bộ lọc
          </button>
        )}
      </div>

      <div className="filter-grid">
        <label className="search-box" htmlFor="transaction-search">
          <span>⌕</span>

          <input
            id="transaction-search"
            type="search"
            value={searchTerm}
            onChange={(event) => onSearchChange(event.target.value)}
            aria-label="Tìm theo cửa hàng, nội dung, ghi chú hoặc danh mục"
            placeholder="Tìm cửa hàng, nội dung hoặc ghi chú…"
          />
        </label>

        <select
          aria-label="Lọc theo loại giao dịch"
          value={typeFilter}
          onChange={(event) => onTypeChange(event.target.value)}
        >
          <option value="all">Tất cả loại</option>
          <option value="income">Khoản thu</option>
          <option value="expense">Khoản chi</option>
        </select>

        <select
          aria-label="Lọc theo danh mục"
          value={categoryFilter}
          onChange={(event) => onCategoryChange(event.target.value)}
        >
          <option value="all">Tất cả danh mục</option>

          {categories.map((category) => (
            <option value={category} key={category}>
              {category}
            </option>
          ))}
        </select>

        <label className="date-filter">
          <span>Từ ngày</span>
          <input
            type="date"
            value={startDate}
            max={endDate || undefined}
            onChange={(event) => onStartDateChange(event.target.value)}
          />
        </label>

        <label className="date-filter">
          <span>Đến ngày</span>
          <input
            type="date"
            value={endDate}
            min={startDate || undefined}
            onChange={(event) => onEndDateChange(event.target.value)}
          />
        </label>
        {[
          ["min", "Số tiền từ"],
          ["max", "Số tiền đến"],
        ].map(([key, label]) => (
          <label className="date-filter" key={key}>
            <span>{label}</span>
            <input inputMode="numeric" value={formatCurrencyInput(amountFilter[key])}
              aria-invalid={hasInvalidAmountRange}
              aria-describedby={hasInvalidAmountRange ? "transaction-amount-error" : undefined}
              onChange={(event) => onAmountChange(key, sanitizeCurrencyInput(event.target.value))} />
          </label>
        ))}
        <label className="filter-checkbox">
          <input type="checkbox" checked={amountFilter.receiptOnly}
            onChange={(event) => onReceiptOnlyChange(event.target.checked)} />
          Chỉ giao dịch có hóa đơn
        </label>
      </div>

      {hasInvalidAmountRange && (
        <p id="transaction-amount-error" className="filter-error" role="alert">Nhập khoảng tiền hợp lệ, từ thấp đến cao.</p>
      )}
      {hasInvalidDateRange && (
        <p className="filter-error" role="alert">
          Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.
        </p>
      )}
    </section>
  );
}

export default TransactionFilters;
