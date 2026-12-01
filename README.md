# StudyDocs Support - Tài liệu PDF

Extension Chrome (Manifest V3) hỗ trợ sinh viên tải tài liệu **Studocu**, **Scribd**, **SlideShare** thành PDF.

- **Studocu**: tạo PDF qua hộp thoại in của Chrome, có trang bìa và chân trang giống bản tải chuẩn của Studocu (logo, QR, "Downloaded by" theo tài khoản đang đăng nhập), thêm trang trống cuối chỉ chứa chân trang.
- **Scribd / SlideShare**: reader mode, tải trực tiếp hoặc qua hộp thoại in.
- Đặt tên file dạng `[trang] - Tên tài liệu.pdf`.
- Giữ text layer khi tải trực tiếp (không phải ảnh chụp).

## Cài đặt

Xem hướng dẫn chi tiết: [HUONG-DAN.md](HUONG-DAN.md).

## Cách dùng

1. Mở một tài liệu trên Studocu / Scribd / SlideShare.
2. Bấm icon **StudyDocs Support**.
3. **Studocu**: chọn tốc độ nạp trang → **Tải PDF** → trong hộp thoại in chọn **Save as PDF**, bật **Background graphics**.
4. **Scribd / SlideShare**: bấm **Tải PDF** hoặc **In / Lưu PDF** → chọn **Save as PDF**.
5. Nếu nội dung chưa nạp đủ: bấm **Xóa cookie Studocu & tải lại**, đăng nhập lại rồi thử lại.

## Cấu trúc

```
manifest.json
native-print.js        # bìa + chân trang + ép layout in cho Studocu
native-print.css
popup/                 # UI popup
content/               # nạp lazy-load, reader mode
background.js          # điều phối in / tải PDF
offscreen/             # chuyển PDF thành blob để tải
vendor/qrcode.js       # tạo QR trên bìa và chân trang
icons/
HUONG-DAN.md           # hướng dẫn cài đặt
```

## Cách hoạt động

1. Content script tự cuộn trang để tài liệu render đủ các trang và ép ảnh lazy-load sang eager.
2. **Studocu**: chờ trang hydrate xong, đo kích thước từng trang, thêm trang bìa + chân trang, đặt `@page` theo đúng khổ từng trang rồi mở hộp thoại in của Chrome.
3. **Scribd / SlideShare**: dò frame chứa tài liệu, dựng reader mode, tải trực tiếp bằng `Page.printToPDF` nếu được, không thì mở hộp thoại in.
4. Tên file được đặt ngay trước khi in/tải.

## Lưu ý

- Không dùng endpoint tải riêng của trang nguồn; chỉ xử lý nội dung đang hiển thị.
- Các trang có thể đổi giao diện bất cứ lúc nào. Nếu không tìm thấy trang, thử tốc độ **Chậm** hoặc tải lại trang.
- Chỉ dùng cho mục đích học tập cá nhân; ưu tiên tài liệu bạn có quyền truy cập.
