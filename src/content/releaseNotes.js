export const releaseNotes = [
  {
    id: "monthly-planning",
    date: "2026-12-09",
    title: "Lên kế hoạch thu chi",
    items: [
      {
        category: "Tính năng mới",
        title: "Đặt giới hạn riêng cho từng khoản chi",
        description: "Đặt ngân sách cho Ăn uống, Di chuyển hoặc danh mục tự tạo. MoneyFlow sẽ nhắc khi một mục đã dùng từ 80% giới hạn.",
        action: { label: "Mở Ngân sách", target: "budget" },
      },
      {
        category: "Tính năng mới",
        title: "Xem thu chi thay đổi thế nào qua từng tháng",
        description: "So sánh thu, chi và số dư với tháng trước, rồi xem danh mục nào tăng hoặc giảm nhiều nhất.",
        action: { label: "Mở Tổng kết tháng", target: "statistics" },
      },
      {
        category: "Tính năng mới",
        title: "Nhắc tiền trọ, hóa đơn và các khoản định kỳ",
        description: "Đặt lịch hằng tháng và kiểm tra biểu mẫu điền sẵn trước khi ghi nhận giao dịch.",
        action: { label: "Mở Khoản định kỳ", target: "recurring" },
      },
      {
        category: "Cải tiến",
        title: "Cảnh báo trước khi lưu hóa đơn có thể bị trùng",
        description: "MoneyFlow hiện giao dịch đã lưu có ảnh hoặc thông tin tương tự để cậu đối chiếu.",
        action: { label: "Mở Quét hóa đơn", target: "scan" },
      },
    ],
  },
  {
    id: "receipt-camera-stability",
    date: "2026-12-09",
    title: "Quét hóa đơn ổn định hơn",
    items: [
      {
        category: "Cải tiến",
        title: "Hướng dẫn canh hóa đơn ngay trên camera",
        description: "MoneyFlow nhắc khi ảnh thiếu sáng, chữ chưa rõ hoặc có mép nằm ngoài khung. Camera đợi hình ổn định rồi tự chụp.",
        action: { label: "Thử quét hóa đơn", target: "scan" },
      },
    ],
  },
  {
    id: "mobile-receipt-framing",
    date: "2026-12-07",
    title: "Canh khung quét trên điện thoại",
    items: [
      {
        category: "Đã sửa",
        title: "Đưa khung quét lên ngay dưới tiêu đề",
        description: "Khung vuông trên điện thoại giúp dễ đưa trọn hóa đơn vào vùng camera sẽ quét.",
      },
    ],
  },
];
