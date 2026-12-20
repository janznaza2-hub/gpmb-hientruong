
## v9 – Hồ sơ thửa
- Sơ đồ thửa: có **số điểm ranh** (khớp bảng tọa độ VN-2000) và **các thửa liền kề** (kèm số thửa).
- Thêm sơ đồ thửa trên **ảnh vệ tinh** (cần có mạng khi xuất hồ sơ; ảnh được nhúng vào file).
- Diện tích/chu vi theo ranh tính phẳng trên VN-2000 (khớp CAD) khi gói có kinh tuyến trục; hồ sơ ghi rõ chênh lệch so với diện tích nhãn.
- Link **Google Maps** (xem vị trí, chỉ đường) trong bảng thông tin thửa và hồ sơ.

## v10 – Nhật ký và phân quyền
- Menu → **Nhật ký thay đổi / hoàn tác**: ghi lại mỗi lần sửa tiến độ, ghi chú, chủ hộ, số thửa (giá trị cũ → mới, giờ, người sửa); bấm **Hoàn tác** để trả về giá trị cũ.
- **Phân quyền** (chạy lại `supabase_setup.sql` một lần): bảng `members` có cột `role` = `view` (chỉ xem) / `edit` / `admin`. Tài khoản `view` chỉ đọc, app không gửi thay đổi lên nhóm; máy chủ cũng chặn ghi (RLS).
  Đổi vai trò: `update public.members set role='view' where project='...' and user_id=(select id from auth.users where email='...');`

## Bản máy tính – bảng Kiểm tra
- Mỗi dòng có **Mức**: Nặng / Cảnh báo / Lưu ý, sắp theo mức.
- Thêm kiểm tra: thiếu DT nhãn, thu hồi > DT ranh/nhãn, thửa quá nhỏ (mảnh thừa).
- Chuột phải vào bảng: lọc theo loại lỗi, đổi **ngưỡng lệch diện tích ranh/nhãn** (mặc định 2 %), **xuất CSV**.

## v11 – Nhiều dự án và bản vẽ nền DXF
- Menu → **Dự án trên máy**: tạo, mở, đổi tên, xóa nhiều dự án. Mỗi dự án có gói thửa, cập nhật, ghim, hình vẽ, ảnh, nhật ký và bản vẽ nền riêng (dữ liệu cũ nằm trong "Dự án 1"). Đồng bộ trực tuyến gắn với dự án đang mở lúc bật; sang dự án khác thì tạm dừng, tránh gửi nhầm dữ liệu.
- Menu → **Bản vẽ nền (DXF)**: mở file `.dxf` ASCII (tọa độ VN-2000 hoặc kinh/vĩ độ; tự nhận X/Y đảo, cần kinh tuyến trục như khi xuất hồ sơ). Hiện LINE, POLYLINE, CIRCLE, ARC, TEXT/MTEXT; bật/tắt từng layer; lưu theo dự án.
- **DWG / DGN**: điện thoại không đọc trực tiếp. Mở bằng GPMB trên máy tính → Xuất bản vẽ → DXF → chép sang điện thoại.

## v12/v13 – Mở DWG và DGN trên điện thoại
- Menu → Bản vẽ nền: mở `.dxf`, `.dwg`, `.dgn` (DGN V7 và V8). DWG/DGN/DXF nhị phân đọc bằng **cadkit-wasm** (bộ đọc CAD thuần Rust, giấy phép MIT/Apache-2.0, chạy trong trình duyệt, file không rời khỏi máy), đổi sang DXF rồi vẽ lên bản đồ. Bộ đọc tải từ jsDelivr ở lần dùng đầu (cần mạng) rồi được lưu đệm để dùng khi mất mạng. DXF ASCII đọc trực tiếp, không cần mạng.
- Hỗ trợ thực thể: LINE, LWPOLYLINE/POLYLINE, CIRCLE, ARC, TEXT/MTEXT (khối INSERT được cadkit bung ra nếu có; hatch, dim chưa vẽ).
- Dự phòng: bản máy tính khi xuất gói iPhone hỏi có xuất kèm bản vẽ nền DXF (đổi từ DWG/DGN) để mở trên điện thoại.

## v14 – Tính diện tích thu hồi từ bản vẽ
- Menu → **Tính diện tích thu hồi từ bản vẽ**: chọn layer có polyline **kín** của bản vẽ nền (ranh thu hồi / ranh dự án) và/hoặc vùng vẽ tay; app cắt với từng thửa (diện tích phần giao, tính phẳng theo VN-2000), hiện bảng, xuất CSV.
- Tùy chọn "Quy theo diện tích nhãn": nhân tỷ lệ DT nhãn / DT ranh để khớp hồ sơ pháp lý (bật mặc định).
- **Áp dụng** ghi vào từng thửa (DT thu hồi, DT còn lại), có trong Nhật ký để hoàn tác, đồng bộ lên nhóm. Bản máy tính khi nhập kết quả iPhone ghi thêm `thu_hoi_iphone.tsv` trong thư mục dự án.
- Giới hạn: vùng thu hồi phải là polyline kín không có lỗ; các vùng không nên chồng lên nhau (sẽ bị tính hai lần).

## v15 – Dựng thửa từ bản vẽ trên điện thoại
- Khi chưa có gói thửa, "Tính diện tích thu hồi" hướng dẫn nạp gói (Menu → Nạp gói dữ liệu từ máy tính…) hoặc **dựng thửa ngay từ bản vẽ đang mở**: chọn layer ranh thửa (nét rời cũng được; tự nối nút giao, chữ T, bỏ đoạn cụt), layer nhãn số thửa, layer diện tích (tùy chọn). Ô không có nhãn được đặt tên K1, K2…
- Thửa dựng từ bản vẽ chưa có tên chủ, loại đất; muốn đầy đủ vẫn nên nạp gói xuất từ máy tính.

## v16 – Hộp chọn layer như bản độc lập
- Bản vẽ nền → **Chọn layer, dựng thửa, tính thu hồi…**: hộp chọn Ranh thửa / Nhãn-số thửa / Loại đất / Diện tích / Ranh bổ sung / Ranh thu hồi-dự án, **tự nhận dạng theo nội dung layer** (như LayerDetect), nhớ lựa chọn theo dự án. Hỗ trợ nhãn gộp dạng `LUC 697/106`.
- Nút **Dựng thửa** (từ bản vẽ) và **Tính thu hồi** (dựng thửa nếu chưa có, rồi tính phần giao với ranh thu hồi).
