# Hướng dẫn cài đặt StudyDocs Support

Extension Chrome giúp tải tài liệu **Studocu**, **Scribd**, **SlideShare** thành file PDF, có bìa và chân trang giống bản tải chuẩn của Studocu.

Repo: https://github.com/bqthien511/StudyDocs-Support

## Yêu cầu

- Google Chrome (hoặc Microsoft Edge / trình duyệt Chromium) phiên bản **116 trở lên**.
- Đã đăng nhập tài khoản Studocu (để tải tài liệu).

## Cài đặt

1. Vào https://github.com/bqthien511/StudyDocs-Support
2. Bấm nút xanh **Code** → **Download ZIP**.
3. Giải nén file ZIP ra một thư mục cố định (ví dụ `E:\StudyDocs-Support`). Không xóa thư mục này sau khi cài.
4. Mở Chrome, truy cập `chrome://extensions`.
5. Bật **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
6. Bấm **Load unpacked** (Tải tiện ích đã giải nén) → chọn thư mục vừa giải nén.
   - Phải chọn đúng thư mục **có file `manifest.json`** (thường tên là `StudyDocs-Support-main`).
7. Ghim extension lên thanh công cụ bằng biểu tượng mảnh ghép.

## Cách dùng

### Studocu

1. Mở trang tài liệu trên Studocu, đợi nội dung hiển thị xong.
2. Bấm icon **StudyDocs Support**.
3. Chọn **Tốc độ nạp trang** (nên để **Vừa**).
4. Bấm **Tải PDF**.
5. Trong hộp thoại in của Chrome:
   - **Destination** (Đích): chọn **Save as PDF**.
   - Mở **More settings** (Cài đặt khác) → bật **Background graphics** (Đồ họa nền).
   - Bấm **Save**.
6. File PDF có bìa, chân trang và tên dạng `[studocu.vn] - Tên tài liệu.pdf`.

Nếu trang chưa tải hết nội dung, bấm **Xóa cookie Studocu & tải lại**, đăng nhập lại rồi thử lại.

### Scribd / SlideShare

1. Mở tài liệu trên Scribd hoặc SlideShare.
2. Bấm icon **StudyDocs Support**.
3. Ở mục dành cho Scribd/SlideShare, bấm **Tải PDF** hoặc **In / Lưu PDF**.
4. Chọn **Save as PDF** trong hộp thoại in.

## Cập nhật phiên bản mới

1. Tải ZIP mới từ GitHub và giải nén đè lên thư mục cũ.
2. Vào `chrome://extensions` → bấm nút **Reload** (tải lại) trên extension.

## Xử lý lỗi

- **Không thấy nút tải:** kiểm tra đang mở đúng trang tài liệu, extension đang bật, sau đó tải lại trang (F5).
- **PDF trắng hoặc thiếu trang:** đợi trang tải xong, chọn tốc độ **Chậm/Vừa** rồi thử lại.
- **Bị đăng xuất hoặc lỗi cookie:** bấm **Xóa cookie Studocu & tải lại** rồi đăng nhập lại.
- **Studocu đổi giao diện:** báo lỗi tại mục **Issues** trên GitHub.

## Gỡ cài đặt

Vào `chrome://extensions` → bấm **Remove** (Xóa) trên extension.

## Lưu ý

Chỉ dùng cho mục đích học tập cá nhân. Hãy tôn trọng bản quyền và điều khoản sử dụng của các trang tài liệu.
