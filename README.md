# Nhà kính IoT · CSE3069

Dashboard theo dõi nhiệt độ, độ ẩm và điều khiển bơm, quạt qua MQTT. Có thể chạy thiết bị mô phỏng `sim-01` trên Windows mà không cần cắm bo. Chế độ phần cứng dùng `esp32-01` qua USB hoặc Wi-Fi.

[Thuyết trình và demo 5 phút](THUYET-TRINH-5-PHUT.md) · [Giải thích mã nguồn](GIAI-THICH-CODE.md) · [Firmware Farm House](hardware/esp32/esp32.ino)

## Giao diện Mầm IoT

Trên [trang tổng quan](http://127.0.0.1:3001/), chọn thiết bị ở đầu trang. Nút **Khóa an toàn** dùng để khóa cả bơm và quạt. Nút cài đặt cạnh **Máy bơm** mở cấu hình thời gian và công suất. Bấm biểu tượng tải xuống ở biểu đồ để xuất CSV. Mở **Mô phỏng** để thử sự cố với sim-01. Trên điện thoại, nút menu nằm ở góc trên bên trái.

Giao diện dùng [phông Manrope](app/public/assets/LICENSE-Manrope.txt) và [biểu tượng Lucide](app/public/assets/LICENSE-Lucide.txt) lưu cục bộ. Dashboard không tải mô hình 3D.

## Chạy mô phỏng trên Windows

Cần Git, Node.js kèm npm, OpenSSL có trong PATH và Eclipse Mosquitto ở `C:\Program Files\mosquitto`, bao gồm `mosquitto_passwd.exe`. Dùng PowerShell để chạy từ thư mục chứa dự án.

```powershell
git clone https://github.com/geRSun1/GreenHouse-IoT-CSE3069.git
Set-Location GreenHouse-IoT-CSE3069
node local.mjs
```

Lần đầu cần mạng để cài Node.js 22 cục bộ và các gói npm. Trình khởi động đặt dữ liệu trong `.local-windows/`, tạo tài khoản thử nghiệm và chứng chỉ riêng cho máy này. Web dùng cổng 3001, broker dùng 8883 trên địa chỉ loopback.

1. Mở [dashboard trên máy](http://127.0.0.1:3001/) sau khi thấy `[sim-01] online`.
2. Chọn tài khoản quản trị mẫu trên trang đăng nhập và thiết bị **Mô phỏng · sim-01**.
3. Bấm **Chạy bơm** và theo dõi biểu đồ **Bơm & quạt**. Mặc định bơm mô phỏng chạy tối đa 20 giây rồi nghỉ 10 giây.
4. Thử riêng **Mất mạng** và **Mất điện**. Dữ liệu gửi bù được vẽ nét đứt. Khoảng mất điện để trống và khi có điện lại hai tải bị khóa.
5. Dừng bằng Ctrl+C hoặc chạy `node local.mjs stop` tại cửa sổ PowerShell khác trong cùng thư mục.

Tài khoản mẫu chỉ phục vụ thử nghiệm cục bộ. Chế độ phần cứng dùng bộ tài khoản riêng. Không đưa thư mục `.local-windows/` vào Git.

## Hệ thống hoạt động ra sao?

```text
Trình duyệt  ── HTTP gửi lệnh ──►  Node.js  ◄── MQTT/TLS ──► Mosquitto
             ◄─ SSE cập nhật ───     │                         ├── sim-01
                                   SQLite                     └── esp32-01
```

Node.js cấp `cmd_id`, kiểm tra quyền trước khi phát lệnh và đối chiếu xác nhận từ thiết bị. Thiết bị quản lý trạng thái DỪNG, CHẠY và LỖI. Luật quạt tự động đề xuất bật từ 30 °C và tắt từ 28 °C trở xuống. Các thông số này dùng cho bài thực hành.

| Đường dẫn | Chức năng |
|---|---|
| [`local.mjs`](local.mjs) | Khởi động hệ thống trên Windows |
| [`app/`](app/) | Dịch vụ Node.js, web, mô phỏng, SQLite và kiểm thử |
| [`mqtt/`](mqtt/) | Quyền truy cập topic, cấu hình broker, các script mẫu cho macOS |
| [`hardware/esp32/`](hardware/esp32/) | Firmware tích hợp cho bo Farm House, bơm và quạt độc lập |
| [`firmware/`](firmware/) | Bài mẫu ESP32 có web và MQTT, bao gồm chương trình Uno đọc DHT11 |
| [`data/`](data/) | Bài thực hành web HTTP trên ESP32, I²C, ngắt ngoài và timer |
| [`sleep/`](sleep/) | Thử nghiệm ngủ sâu cho thiết bị đo |
| [`docs/uml/`](docs/uml/) | Sơ đồ PlantUML của kiến trúc mẫu |

## Phần cứng

Bản tích hợp ở `hardware/esp32/` dùng Arduino-ESP32 3.x, ArduinoJson 7, DHT sensor library và Adafruit Unified Sensor. Trong mã, bơm J9 dùng GPIO5/17 và quạt J10 dùng GPIO23/22. Bơm bật/tắt có giới hạn 3–20 giây. Khi khởi động, firmware khóa cả hai tải. Cần kiểm tra mạch công suất và phiên bản bo trước khi sử dụng. ACK cho biết chương trình đã xử lý lệnh. Muốn xác nhận có nước chảy cần quan sát hoặc đo độc lập.

- **USB** là chế độ mặc định của sketch tích hợp. Khi bo đã chạy firmware tương ứng, dừng phiên dashboard cũ rồi chạy `node local.mjs usb COM5`, thay `COM5` bằng cổng thực tế. Có thể tiếp tục chọn `sim-01`.
- **Wi-Fi** dùng `node local.mjs prepare <IP_LAN>` với địa chỉ IPv4 nội bộ của máy chạy broker để tạo `hardware/esp32/network.local.h`. Sao chép `wifi.example.h` thành `wifi.local.h` và điền Wi-Fi trên máy riêng. Bản firmware biên dịch khi có đủ hai tệp này dùng MQTT qua TLS. Chạy dashboard bằng `node local.mjs wifi <IP_LAN>`. Các lệnh Node.js không nạp firmware.
- **Bản mẫu PlatformIO** ở `data/` và `firmware/` dùng chân điều khiển khác, giới hạn mặc định 15 giây. Sao chép `src/secrets.example.h` thành `src/secrets.h` bên trong dự án tương ứng và thay giá trị mẫu bằng thông tin riêng. Với `firmware/` cần thêm `src/ca_cert.h` từ CA của broker mẫu. Các script `mqtt/tls/make-certs.sh` và `mqtt/tls/ca-header.sh` phục vụ quy trình macOS. Bản `sleep/` cần thêm `sleep/src/sleep_secrets.h` theo tệp mẫu.

## Kiểm thử

Sau khi đã chạy trình khởi động trên Windows, tại thư mục gốc dùng Node.js 22 cục bộ để khớp phiên bản của thư viện SQLite.

```powershell
& .\.local-windows\node_modules\node-win-x64\bin\node.exe --test app/test/*.test.js
```

Bộ kiểm thử kiểm tra lệnh MQTT và ACK, phân quyền, trạng thái giao diện, đồ thị, gửi bù, SQLite và quy tắc quạt. Kết quả phần mềm và mô phỏng không thay thế phép thử với tải thực.

## Nguồn tham khảo

Dự án học phần phát triển từ [mã mẫu GreenHouse_IoT của kienbh](https://github.com/kienbh/GreenHouse_IoT/tree/401aab11ba42e90688fe3106f55fd1bdb4c48665). Bản mẫu cung cấp nền tảng MQTT, dashboard, các bài firmware, sơ đồ UML và hai mô hình GLB. Bản này bổ sung trình chạy Windows, cầu USB–MQTT, firmware Farm House, điều khiển tải, biểu đồ và kịch bản mô phỏng.
