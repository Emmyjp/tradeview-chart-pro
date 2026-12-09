# TradeView Chart Pro

Giao diện biểu đồ tài chính tương tác theo phong cách **TradingView**, xây dựng với **Vite** và **TradingView Lightweight Charts**.

## Tính năng chính

- **Biểu đồ thời gian thực (Real-time):** Kết nối trực tiếp Binance REST & WebSocket API (tự động chuyển sang chế độ mô phỏng mượt mà nếu mất kết nối mạng).
- **Đa dạng kiểu biểu đồ:** Biểu đồ nến (Candles), Nến rỗng (Hollow Candles), Thanh OHLC (Bars), Đường (Line), Vùng (Area).
- **Khung thời gian linh hoạt:** `1m`, `5m`, `15m`, `1h`, `4h`, `1D`, `1W`.
- **Chỉ báo kỹ thuật tích hợp:**
  - `Volume` (Khối lượng giao dịch)
  - `EMA 20`, `EMA 50`, `SMA 200`
  - `Bollinger Bands (20, 2)`
  - `RSI (14)` hiển thị ở khung phụ đồng bộ trục thời gian với biểu đồ chính
- **Công cụ vẽ nhanh:** Đặt đường ngang hỗ trợ/kháng cự (Horizontal Line), gắn điểm đánh dấu (Marker), căn chỉnh khung nhìn, xóa nhanh toàn bộ nét vẽ.
- **Danh sách theo dõi (Watchlist) & Chi tiết 24h:** Theo dõi trực tiếp biến động giá, tìm kiếm nhanh (`Ctrl + K`), xem Cao/Thấp/Khối lượng 24h.
- **Tiện ích TradingView:** Chuyển giao diện Tối / Sáng, thang đo `log` / `auto`, chụp ảnh biểu đồ PNG.

## Cài đặt & Chạy dự án

```bash
npm install
npm run dev
```

Build production:

```bash
npm run build
npm run preview
```
