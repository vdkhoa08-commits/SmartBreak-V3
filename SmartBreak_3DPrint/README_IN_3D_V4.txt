HƯỚNG DẪN IN 3D & LẮP RÁP — SMARTBREAK PHIÊN BẢN V4-SHORT LIỀN KHỐI ZERO-CLASH (11.0 CM)
=============================================================================================================

1. BỘ FILE STL V4-SHORT MỚI NHẤT CẦN GỬI IN (CHỐNG CẤN WORST-CASE +3.40 MM, 0 OPEN EDGES)
- SmartBreak_Body_V4.stl : Thân hộp V4-Short liền khối 360° (thân chính 95.00 × 110.00 × 47.00 mm; cả 2 tai dây đeo: 111.00 × 110.00 × 47.00 mm; thể tích đặc 73.45 cm³, 6,586 tam giác, 0 open edges)
- SmartBreak_Lid_V4.stl  : Nắp hộp V4-Short phẳng liền mạch (95.00 × 110.00 × 16.00 mm; thể tích đặc 24.47 cm³, 6,504 tam giác, 0 open edges, 0 overhang > 45°)
- STL_Preview_V4_4Views.png : Ảnh tổng quan 4 góc nhìn (Body / Lid / Assembled / Exploded View)
- Tổng kích thước lắp ráp: 95.00 × 110.00 × 49.50 mm (cả tai dây: 111.00 × 110.00 × 49.50 mm)
- Tổng thể tích nhựa đặc: 97.93 cm³ (~80–95 gram nhựa khi in ở 15–20% infill).

2. KIỂM CHỨNG AN TOÀN CHỐNG CẤN PIN 18650 ↔ LCD I2C TRONG TRƯỜNG HỢP XẤU NHẤT (WORST-CASE)
Đã cập nhật 4 nâng cấp đảm bảo lắp thực tế KHÔNG BAO GIỜ chạm giữa viên pin 18650 (phồng lưng pin) và biến trở xanh / jump đèn nền của mạch I2C:
- Gờ kê gầm Shield 18650 hạ từ 4.5 mm -> 3.0 mm (Z = 2.0..5.0 mm, rãnh giữa 27.2 mm cho Micro-USB & linh kiện SMD) => Đỉnh thực tế viên pin 18650 ở Z = 27.50 mm.
- Chiều cao Thân hộp tăng +3.0 mm lên 47.0 mm (Assembled 49.50 mm) & Trụ bắt LCD hạ từ 5.0 mm -> 4.0 mm (Z_lid = 2.5..6.5 mm, lỗ ren Ø2.15 mm sâu 4.5 mm với 2.0 mm nhựa mặt ngoài cho vít M2.5×5) => Điểm thấp nhất của biến trở/jump I2C ở Z = 30.90 mm, DƯ CHẮC +3.40 mm trên đỉnh pin!
- Lòng khoang chứa 18650 Shield V3 mở rộng lên 32.2 mm (X = 60.3..92.5 mm) => Nghiêng nhẹ thả thẳng bo Shield 30.0 mm có nút gạt công tắc nhô cạnh bên vào hộp cực dễ dàng.
- Mẹo lắp: Xoay chiều LCD 1602 sao cho hàng 16 chân + bo I2C nằm về phía bên TRÁI (phía vách ngăn Breadboard), khoảng hở thực tế trên lưng pin 18650 sẽ còn thoáng hơn nữa (> 6 mm).

3. CÁC TÍNH NĂNG ĐÃ ĐƯỢC GIỮ NGUYÊN & KHÓA CHUẨN
- Vị trí Loa Buzzer (X = 38.02, Y = 63.80 mm — Phễu loa 1B nón xuôi 16 mm, hở +12.5 mm trên Buzzer không đè dây) & Cổ LED Ø5.2 mm (X = 38.02, Y = 76.00 mm) khớp ảnh thước kẻ Breadboard 400 lỗ.
- Khoang trống 19.4 mm dưới đuôi Breadboard (Y = 88.1..107.5 mm) dùng giấu bó dây Dupont nối LCD I2C.
- 2 khe né mấu gài cạnh Breadboard trên vách ngăn giữa (Y = 18..28 & 60.5..71.0 mm) thả mạch không cần cắt gọt.
- 4 ô cổng gọn trên thân liền khối: Type-C ESP32 (22 × 12 mm), USB-A Shield (17.4 × 10 mm), Công tắc ON/OFF (18 × 9 mm), Micro-USB (20 × 9 mm), kèm lỗ soi LED đáy Ø5.0 mm tại (76.4, 64.0).
- Bo 4 góc đứng ngoài + Vát đáy 35° + Cặp tai dây trung tâm Velcro 25 mm (khe 29.0 × 4.5 mm có gân tam giác gia cường).

4. THÔNG SỐ SLICER KHUYẾN NGHỊ GỬI SHOP IN 3D
- Vật liệu     : PETG (khuyên dùng) hoặc PLA+
- Tỉ lệ        : Giữ nguyên 100% (hệ mm), giữ nguyên mặt phẳng Z = 0 úp bàn in của cả 2 file
- Layer height : 0.20 mm (Nozzle 0.4 mm)
- Wall loops   : 3–4 walls (để bắt vít trực tiếp 304 M3x10 & M2.5x5 chắc chắn)
- Infill       : 15–20% Gyroid hoặc Grid
- Supports     : Để Auto theo mặc định của shop (Nắp ra đúng 0g support, Thân chỉ có ~1.5g nằm trong 4 ô cổng vách 2.5 mm rất dễ tháo).
