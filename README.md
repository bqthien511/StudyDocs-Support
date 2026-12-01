# StudyDocs Support - Tài liệu PDF

Extension Chrome (Manifest V3) hỗ trợ sinh viên xem trước và lưu tài liệu thành PDF:

- **Studocu** (`studocu.com`, `studocu.vn`, `studocu.id`, `studeersnel.nl`): tải PDF trực tiếp, không hiện hộp thoại in.
- **Scribd**: nhận diện khung xem tài liệu trong iframe, dựng reader mode và in đúng khung tài liệu.
- **SlideShare**: reader mode + in trang hiện tại (best-effort theo DOM).
- **Trang thường**: in / lưu cả trang thành PDF.
- Đặt tên file dạng `[studocu.com] - Tên tài liệu.pdf` (hoặc `[scribd.com]`, `[slideshare.net]`).
- Giữ text layer khi tải trực tiếp (không phải ảnh chụp).

## Cài đặt

1. Mở `chrome://extensions`.
2. Bật **Developer mode**.
3. **Load unpacked** → chọn thư mục `StudyDocs-Support` (thư mục chứa `manifest.json`).

## Cách dùng

1. Mở một tài liệu trên Studocu / Scribd / SlideShare.
2. Bấm icon **StudyDocs Support**.
3. **Xem trước**: mở reader mode, ẩn UI/quảng cáo, có thanh nổi (Tải PDF / In / Đóng).
4. **Tải PDF**:
   - Studocu: tự cuộn nạp hết trang, in bằng `Page.printToPDF` và lưu một file vào thư mục Downloads.
   - Scribd/SlideShare: mở hộp thoại in của Chrome → chọn **Save as PDF** (file gợi ý đã đúng tên).
5. **In / Lưu PDF**: luôn dùng hộp thoại in gốc của Chrome (dự phòng khi tải trực tiếp lỗi).
6. Nếu báo lỗi debugger: đóng DevTools rồi thử lại.

## Cấu trúc

```
manifest.json
background.js          # điều phối in PDF, debugger, tải file
content/content.js     # quét lazy-load, reader mode, chuẩn bị bản in, chọn frame
content/content.css    # style reader mode + @media print
popup/                 # UI popup
offscreen/             # chuyển base64 PDF thành blob URL để tải
icons/
```

## Cách hoạt động

1. Content script tự cuộn trang để tài liệu render đủ các trang:
   - Studocu: `.page-content`, fallback `.pf` / `[data-page-index]`.
   - Scribd: `.outer_page_container .outer_page`, fallback `.outer_page[id^="outer_page_"]`.
   - SlideShare: `[data-testid="slide-container"]`, `.slide-container`, `.slide` (best-effort).
2. Ép ảnh lazy-load sang eager, chờ tải xong.
3. Dựng reader mode: giữ lại đúng nhánh DOM chứa tài liệu, ẩn phần còn lại.
4. Đo kích thước trang, đặt mỗi trang đúng khổ giấy, thêm `@page`.
5. Với Studocu: background gắn `chrome.debugger`, gọi `Page.printToPDF` (giữ text layer), gỡ debugger, lưu qua offscreen + `chrome.downloads`.
6. Với Scribd/SlideShare: popup dò frame chứa tài liệu (`webNavigation.getAllFrames` + ping từng frame), reader mode chạy ngay trong frame đó và gọi `window.print()` — Chrome desktop chỉ in đúng iframe chứa tài liệu.

## Lưu ý

- Không dùng endpoint tải riêng của trang nguồn; chỉ xử lý nội dung đang hiển thị.
- Extension cần quyền `debugger` để in PDF không hộp thoại trên Studocu; Chrome hiện thanh "đang gỡ lỗi" trong lúc in (tự tắt sau khi xong).
- Các trang có thể đổi giao diện bất cứ lúc nào. Nếu không tìm thấy trang, thử tốc độ **Chậm** hoặc tải lại trang.
- Chỉ dùng cho mục đích học tập cá nhân; ưu tiên tài liệu bạn có quyền truy cập.
