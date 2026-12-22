# Nhà kính IoT • Đọc từ nút CHẠY đến chân GPIO

**Mục tiêu** là giải thích được ba việc khi mở mã nguồn. Ai ra lệnh cho bơm? Ai quyết định có cho chạy? Nếu mạng mất giữa chừng, thành phần nào còn có thể dừng bơm?

**Với dashboard MQTT trên máy tính** — Trình duyệt gửi yêu cầu cho Node.js. Node.js kiểm tra quyền rồi gửi lệnh qua Mosquitto. Chương trình nhận lệnh kiểm tra cảm biến, khóa, trạng thái và thời gian nghỉ. Chỉ khi đủ điều kiện nó mới chuyển sang CHẠY. Bộ đếm thời gian nằm tại nơi điều khiển bơm, nên việc dừng theo hạn không cần đợi trang web gửi thêm một lệnh.

[Kịch bản thuyết trình và demo trong 5 phút](THUYET-TRINH-5-PHUT.md)

> **Bản web trực tiếp nằm tại [`data/src/main.cpp`](data/src/main.cpp#L4).** Tệp này chạy web trực tiếp trên ESP32. Lệnh từ trình duyệt đến `handleCtrl()` qua HTTP. Phần MQTT bắt đầu ở một dự án khác, trong thư mục `firmware`. [Mục 4](#vong-lap) đặt hai bản cạnh nhau để bạn lần theo đúng dòng.
>
> [`firmware/src/main.cpp`](firmware/src/main.cpp) là chương trình ESP32 mẫu, mặc định **15 giây**. [`sim_esp32.js`](app/tools/sim_esp32.js) chạy thiết bị ảo, mặc định **20 giây**. [`esp32.ino`](hardware/esp32/esp32.ino) và [`MotorControl.h`](hardware/esp32/MotorControl.h) là mã tích hợp cho bo nhà kính với giới hạn trên **20 giây**. Mỗi chương trình tự quản lý trạng thái của nó.

## Lộ trình đọc theo chủ đề

1. Xem [bản đồ chương trình](#ban-do) để chọn đúng tệp.
2. Theo [một lần bấm CHẠY đã ghi trong SQLite](#vi-du) rồi đọc [đường đi của lệnh và ACK](#duong-di).
3. Mở [`setup()` và `loop()`](#vong-lap), [cảm biến và ghi dữ liệu](#cam-bien), [máy trạng thái](#bom) và [ngắt ngoài](#ngat).
4. Muốn hiểu MQTT ở mức từng hàm, đọc [năm topic](#topic), [cách ESP32 xử lý MQTT](#mqtt) và [USB so với Wi-Fi](#ket-noi).
5. Xem [quạt tự động](#quat), [mất mạng, mất điện và biểu đồ](#do-thi), [các tệp còn lại](#tep) và [câu hỏi ôn tập](#on-tap).

Các liên kết mã dùng số dòng tại thời điểm viết. Trong VS Code, mở đúng tệp rồi nhấn **Ctrl+G** và nhập số sau `#L` nếu trình xem Markdown không tự nhảy đến dòng. Khi mã thay đổi, tìm theo tên hàm.

<a id="ban-do"></a>
## 1. Chương trình nào đang làm gì?

```text
Trình duyệt trên máy tính
    │  HTTP POST gửi lệnh ↓                   ↑ SSE đẩy trạng thái
    └────────────────── app/server.js ────────┘
                              ↕ MQTT
                      Mosquitto (broker)
                        ├── sim-01     ↔ app/tools/sim_esp32.js
                        └── esp32-01   ↔ một trong các đường dưới đây
                               ├── USB  ↔ usb-mqtt.js ↔ Serial ↔ esp32.ino
                               └── Wi-Fi ↔ Transport.h trên ESP32 ↔ esp32.ino
```

Bản mẫu `firmware/src/main.cpp` cũng có thể kết nối trực tiếp tới broker qua Wi-Fi và có web riêng trên ESP32. Bản này dùng cùng tên mặc định `esp32-01` nhưng có cách hiểu lệnh và cách xuất GPIO khác bản tích hợp. Tên thiết bị trên web chưa đủ để xác định mã đang chạy trong bo.

| Câu hỏi | ESP32 mẫu trong `code` | Thiết bị ảo `sim-01` | ESP32 tích hợp `esp32-01` |
|---|---|---|---|
| Điểm bắt đầu | [`setup()`](firmware/src/main.cpp#L1168) và [`loop()`](firmware/src/main.cpp#L1211) | [Đối tượng `s` và các hàm hẹn giờ](app/tools/sim_esp32.js#L19) | [`setup()`](hardware/esp32/esp32.ino#L510) và [`loop()`](hardware/esp32/esp32.ino#L535) |
| Nhận lệnh | HTTP trên bo hoặc MQTT qua `PubSubClient` | MQTT qua thư viện Node.js | USB qua cầu nối hoặc MQTT trực tiếp qua Wi-Fi |
| Đọc nhiệt ẩm | Uno D8 gửi qua I²C | Sinh số giả lập, cho đặt nhiệt độ thử | Mã nguồn hiện có ưu tiên Uno, thử GPIO14 khi chưa tìm được nguồn tốt |
| Chu kỳ báo cáo mặc định | 5 giây | 2 giây | 1 giây |
| Bơm | PWM mặc định 50%, giới hạn mặc định 15 giây, cho cấu hình 3–300 giây | Mặc định 50%, 20 giây, cho cấu hình 3–20 giây | Bật/tắt 100% hoặc 0%, cho cấu hình 3–20 giây, trần 20.000 ms |
| Quạt | LED xanh đóng vai quạt | Biến `s.fan` | Ngõ ra riêng cho quạt |
| Khóa lúc khởi động | Đọc giá trị đã lưu, mặc định mở | Khởi tạo mở, sau mô phỏng mất điện thì khóa | Bắt đầu khóa cả hai tải |
| Gửi bù khi mất mạng | 30 bản ghi rút gọn trong RAM | 30 mẫu có thời điểm đo | Không có bộ đệm gửi bù 30 mẫu như hai bản bên |

**Hai giao diện cần phân biệt**

- [`local.mjs`, dòng 134–180](local.mjs#L134) được viết để khởi động dashboard nhà kính trên máy tính tại `127.0.0.1:3001`, dịch vụ MQTT và thiết bị ảo. Chế độ USB thêm cầu nối. Xem lưu ý về các đường dẫn đã đổi ở mục 13. Việc khởi động các tiến trình Node.js không biên dịch hay thực thi `main.cpp`.
- [`WebServer server(80)`, dòng 32](firmware/src/main.cpp#L32) phục vụ các trang nằm trong firmware mẫu. Trình duyệt có thể gọi trực tiếp API của ESP32.

<a id="vi-du"></a>
## 2. Đọc một lần chạy bơm đã ghi trong dự án

Ví dụ dưới đây lấy từ một lần chạy thử trước đây, ở bảng `commands` và `mqtt_messages` trong `.local-windows/hardware-data/mqtt.sqlite`. Cơ sở dữ liệu của chế độ phần cứng cũng chứa tin của `sim-01` vì chương trình mô phỏng chạy song song. Các mốc là giờ nhận sự kiện tại máy chủ, theo UTC, ngày 22/12/2026.

| Giờ UTC | Sự kiện của `sim-01` | Ý nghĩa khi đọc mã |
|---|---|---|
| 00:38:19.852 | `DUNG → CHAY`, 50%, tối đa 20 giây | Lệnh đầu được nhận, đặt mốc bắt đầu |
| 00:38:21.324 | Yêu cầu CHẠY khác bị từ chối | Đang chạy nên giữ mốc cũ |
| 00:38:21.897 | Mất mạng mô phỏng | Trình mô phỏng vẫn hoạt động trên máy tính |
| 00:38:29.901 | Kết nối lại, có 4 mẫu chờ | Mỗi 2 giây có một mẫu |
| 00:38:29.911 | Đã gửi bù 4 mẫu, bỏ 0 | Bốn điểm có thể được chèn lại vào lịch sử |
| 00:38:39.865 | `CHAY → DUNG`, đủ 20 giây | Kết thúc theo hạn của lần bấm đầu |
| 00:38:40.824 | Bắt đầu mất điện mô phỏng | Bơm đã dừng trước khi mất điện |
| 00:38:46.841 | Có điện lại, 0 mẫu chờ | Khoảng mất điện không có phép đo |

Hai sự kiện bắt đầu và kết thúc cách nhau **20,013 giây** trên đồng hồ máy chủ. Con số này bao gồm thời gian xử lý và truyền sự kiện. Đây là phép quan sát **mô phỏng**. Trong lần này mạng đã phục hồi trước lúc hết hạn. Việc vẫn có thể tự dừng khi mạng còn mất được giải thích bằng bộ hẹn giờ cục bộ ở mục 6.

**Lệnh thứ nhất** được gửi trên `vju/nhakinh/sim-01/cmd`.

```json
{"cmd":"start","cmd_id":"sim-01-mxxz6h8o-3","src":"manual"}
```

**Phản hồi** trên `vju/nhakinh/sim-01/ack` có cùng `cmd_id`.

```json
{
  "cmd_id": "sim-01-mxxz6h8o-3",
  "status": "applied",
  "reason": "",
  "boot": 50802,
  "up_ms": 9584,
  "state": {"ledR": 0, "ledG": 0, "ledArray": 0, "pump": "CHAY", "lock": 0},
  "sim": 1
}
```

`up_ms = 9584` nghĩa là chương trình mô phỏng đã hoạt động 9,584 giây từ lúc khởi động. Muốn biết bơm đã chạy bao lâu, xem `pump.el`. Trong bản tin kế tiếp, `seq = 8`, `t = 27.1`, `h = 59`, `pump.el = 0`, `pump.out = 50` và `pump.lim = 20`. Trạng thái vừa đổi nên số giây chạy còn bằng 0.

Lần bấm thứ hai có mã riêng `sim-01-mxxz6idj-4`. Kết quả là `rejected` vì máy đang CHẠY. Nếu nhận lại đúng mã cũ trong danh sách nhớ, kết quả sẽ là `duplicate`. Hai tình huống đều giữ nguyên giờ dừng nhưng đi qua hai nhánh mã khác nhau.

<a id="duong-di"></a>
## 3. Từ một lần nhấn chuột đến trạng thái trên màn hình

| Bước | Đọc ở đâu | Điều xảy ra |
|---|---|---|
| 1. Nhấn nút | [`dashboard.js`, 245–254](app/public/dashboard.js#L245) | Nút bơm gọi `send({ cmd: 'start' }, 'start')`. Nút quạt dùng `fan: 1`. Khi chọn bo thật, giao diện yêu cầu xác nhận bật tải. |
| 2. Gửi HTTP | [`send()`, 194](app/public/dashboard.js#L194) | Trình duyệt gửi JSON qua `POST /api/cmd/<thiết-bị>`. Thiết bị đang chọn quyết định đích. |
| 3. Xét quyền và điều kiện | [API, 399](app/server.js#L399) · [`rejectCommand()`, 308](app/server.js#L308) | Dịch vụ bỏ các trường nhận dạng do trình duyệt tự đặt, kiểm tra phiên, quyền, định dạng, trạng thái trực tuyến và độ mới của dữ liệu. |
| 4. Tạo lệnh | [`issueCommand()`, 187](app/server.js#L187) | Tạo `cmd_id`, gắn `src`, thêm thông tin phiên cho bo thật, lưu vào SQLite rồi thông báo lệnh đang chờ. |
| 5. Phát MQTT | [`publishCmd()`, 168](app/server.js#L168) | Gửi tới topic `cmd` với QoS 1. Khi thư viện xác nhận gửi, máy chủ ghi thời điểm và bắt đầu chờ ACK. |
| 6. Xử lý tại đích | [`apply()` trên mô phỏng](app/tools/sim_esp32.js#L101) · [`handleDashboard()` trên bo](hardware/esp32/esp32.ino#L269) | Kiểm tra mã trùng, điều kiện tải, cập nhật trạng thái và trả ACK. |
| 7. Ghép phản hồi | [`onAck()`, 210](app/server.js#L210) | Máy chủ ghép đúng `cmd_id` và tên thiết bị, cập nhật kết quả, hủy bộ đếm chờ, tính độ trễ nếu đủ thông tin. |
| 8. Cập nhật web | [`/stream`, 388](app/server.js#L388) · [`EventSource`, 271](app/public/dashboard.js#L271) | Lúc mới mở, trình duyệt nhận ảnh chụp trạng thái hiện tại. Sau đó SSE đẩy từng thay đổi. `render()` vẽ lại giao diện. |

**Đọc kết quả đúng lớp**. HTTP `202` cho biết máy chủ đã tiếp nhận và gửi yêu cầu. Xác nhận MQTT ở QoS 1 cho biết broker nhận gói từ bên gửi. ACK ứng dụng cho biết chương trình tại thiết bị đã xử lý lệnh. Telemetry tiếp theo cho biết trạng thái mà chương trình đang báo. Muốn chứng minh có nước chảy thực sự cần phép đo lưu lượng hoặc quan sát độc lập.

| Kết quả | Cách hiểu |
|---|---|
| `pending` | Đang chờ phản hồi của thiết bị |
| `applied` | Chương trình nhận báo đã áp dụng. Đọc thêm `state` và telemetry |
| `rejected` | Thiết bị từ chối. Đọc trường `reason` trước tiên |
| `duplicate` | Mã đã nằm trong bộ nhớ chống trùng. Không xử lý lệnh lần nữa |
| `timeout` | Mặc định sau 5 giây kể từ xác nhận gửi vẫn thiếu ACK. Trạng thái thực thi chưa biết. ACK muộn vẫn có thể cập nhật lại kết quả |

HTTP `409` có thể xuất hiện ngay khi máy chủ từ chối điều kiện điều khiển, trước khi phát lệnh MQTT. Nếu chưa kết nối broker, API có thể trả `503`. Với `sim-01` và `esp32-01`, API chặn thao tác gửi lại nguyên lệnh cũ.

<a id="vong-lap"></a>
## 4. Giải thích hai tệp `main.cpp` của dự án

### 4.1. Từng thư viện trong phần khai báo có nhiệm vụ gì?

Mở [`data/src/main.cpp`, dòng 4–16](data/src/main.cpp#L4). Các dòng `#include` đưa khai báo kiểu dữ liệu và hàm vào lúc biên dịch. Việc kết nối Wi-Fi chỉ bắt đầu khi chương trình gọi hàm tương ứng trong `setupWiFi()`.

| Thư viện | Dòng mã giúp nhớ | Công dụng trong dự án |
|---|---|---|
| `Arduino.h` | `millis()`, `digitalWrite()` | Đọc thời gian, điều khiển GPIO, dùng `String` và Serial |
| `WiFi.h` | `WiFi.begin()`, `WiFi.softAP()` | ESP32 tham gia mạng có sẵn hoặc phát mạng riêng |
| `WebServer.h` | `WebServer server(80)` | Mở HTTP trên bo và ghép đường dẫn với hàm xử lý |
| `Wire.h` | `Wire.requestFrom(0x08, 4)` | Xin 4 byte nhiệt ẩm từ Uno qua I²C |
| `ESPmDNS.h` | `MDNS.begin(MDNS_NAME)` | Công bố tên `nhakinh.local` trong mạng hỗ trợ mDNS |
| `LittleFS.h` | `LittleFS.open(...)` | Đọc, ghi các tệp nhật ký trong flash của ESP32 |
| `Preferences.h` | `prefs.getUInt(...)` | Đọc, ghi cấu hình dạng khóa và giá trị trong bộ nhớ NVS |
| `driver/gpio.h` | `gpio_set_direction(...)` | Đặt chế độ chân và mô phỏng cạnh tín hiệu cho bài chống dội |
| [`config.h`](data/src/config.h) | `PIN_PUMP_B`, `RUN_LIMIT_S` | Định nghĩa chân, thời gian và các giá trị mặc định |
| [`melodies.h`](data/src/melodies.h) | `Note` | Chứa các nốt nhạc, tần số và độ dài |
| [`webpage.h`](data/src/webpage.h), [`datapage.h`](data/src/datapage.h), [`ctrlpage.h`](data/src/ctrlpage.h) | `INDEX_HTML`, `DATA_HTML`, `CTRL_HTML` | Giao diện được biên dịch vào firmware rồi trả về cho trình duyệt |

Các tệp của ESP32 nằm trong gói Arduino-ESP32 do PlatformIO quản lý. Khi mở cả thư mục dự án, IntelliSense có thể dùng cấu hình C++ Windows. [`data/platformio.ini`](data/platformio.ini) cố định `espressif32@6.10.0` để khớp các hàm LEDC và timer của bản mẫu. Có thể cấu hình `.vscode/c_cpp_properties.json` ở thư mục cha để trỏ đến `data/compile_commands.json` mà PlatformIO sinh ra. Mỗi mục trong tệp JSON cho biết trình biên dịch, macro và thư mục thư viện thực sự dùng cho một tệp nguồn.

### 4.2. Đọc cuối tệp trước, rồi quay lại từng hàm

`setup()` chạy một lần mỗi lần khởi động. `loop()` chạy lặp lại. Đọc từ hai hàm này giúp thấy mỗi tác vụ được gọi khi nào.

| Việc cần tìm | Bản HTTP `data/src/main.cpp` | Bản có MQTT `firmware/src/main.cpp` |
|---|---|---|
| Bắt đầu khởi động | [`setup` 792](data/src/main.cpp#L792) | [`setup` 1168](firmware/src/main.cpp#L1168) |
| Vòng lặp | [`loop` 829](data/src/main.cpp#L829) | [`loop` 1211](firmware/src/main.cpp#L1211) |
| Wi-Fi và mạng riêng | [`setupWiFi` 770](data/src/main.cpp#L770) | [`setupWiFi` 1138](firmware/src/main.cpp#L1138) |
| Đọc cảm biến | [`updateSensor` 108](data/src/main.cpp#L108) | [`updateSensor` 144](firmware/src/main.cpp#L144) |
| Điều khiển bơm | [`updateState` 427](data/src/main.cpp#L427) | [`updateState` 472](firmware/src/main.cpp#L472) |
| Xuất PWM | [`pumpWrite` 388](data/src/main.cpp#L388) | [`pumpWrite` 432](firmware/src/main.cpp#L432) |
| Đọc lệnh bơm | [`handleCtrl` 486](data/src/main.cpp#L486) | [`ctrlFrom` 535](firmware/src/main.cpp#L535) dùng chung cho HTTP và MQTT |
| Đọc lệnh đèn và nhạc | [`handleSet` 753](data/src/main.cpp#L753) | [`setFrom` 816](firmware/src/main.cpp#L816) |
| Ngắt nút và ngắt timer | [525](data/src/main.cpp#L525) và [597](data/src/main.cpp#L597) | [580](firmware/src/main.cpp#L580) và [652](firmware/src/main.cpp#L652) |
| Tiếp nhận MQTT | Không có | [`onMqtt` 981](firmware/src/main.cpp#L981) |

Cả hai bản mở Serial ở 115200, đặt trạng thái đầu ra, chuẩn bị còi và thiết lập bus I²C 100 kHz. Sau đó chương trình khôi phục cấu hình ghi dữ liệu, cài điều khiển và kết nối Wi-Fi. Bản MQTT bổ sung LCD, cấu hình MQTT và một số điều kiện khóa. Cả hai đăng ký các đường dẫn HTTP trước khi gọi `server.begin()`.

Đây là **nguyên thứ tự** vòng lặp trong bản có MQTT.

```cpp
void loop() {
  server.handleClient();
  updateSong();
  updateSensor();
  updateState();
  updateLogger();
  updateFanSafety();
  updateMqtt();
  updateLoopTimer();
  if (busyReq) { cpuBusyTest(); busyReq = false; }
  updateBlink();
  updateLcd();
}
```

- `server.handleClient()` xử lý yêu cầu HTTP đang chờ. `server.on("/api/ctrl", handleCtrl)` đăng ký tên hàm để máy chủ gọi khi có yêu cầu phù hợp.
- [`updateSong()`](firmware/src/main.cpp#L87) kiểm tra thời điểm kết thúc nốt hoặc khoảng nghỉ. [`updateBlink()`](firmware/src/main.cpp#L110) đảo mức dải LED mỗi 500 ms khi `ledArray == 2`. Các vòng chưa đến hạn kết thúc sớm.
- `updateSensor()` đọc định kỳ. `updateState()` kiểm tra bơm **mỗi vòng**, kể cả những vòng chưa tới giờ đọc cảm biến. `updateLogger()` có lịch ghi riêng.
- `updateFanSafety()` xét quạt mô phỏng do luật tự động bật. `updateMqtt()` lo kết nối, nhận lệnh và phát bản tin. `updateLoopTimer()` phục vụ thí nghiệm so sánh độ đều thời gian.
- `cpuBusyTest()` là thí nghiệm cố tình làm CPU bận. [`updateLcd()`](firmware/src/main.cpp#L1115) chỉ ghi lại dòng hiển thị khi nội dung thay đổi và đã đến kỳ kiểm tra.

**Vì sao vẫn thấy `delay()` trong dự án?** `setupWiFi()` có thể đợi 20 lần, mỗi lần 500 ms khi khởi động. Uno cũng có nhịp đọc riêng. Cả hai hàm `updateState()` trên ESP32 đều dùng `millis()`. Một lời gọi kết nối TLS đồng bộ hoặc thao tác ghi flash vẫn có thể làm vòng lặp kéo dài. Bản tích hợp bổ sung bộ hẹn giờ cắt bơm ở mục 6.

### 4.3. Web do ESP32 tự phục vụ

| Trang | API | Mục đích |
|---|---|---|
| `/` | `/api/state`, `/api/set` | Xem trạng thái, đặt đèn, chế độ tự động, âm thanh |
| `/data` | `/api/time`, `/api/log`, `/api/events`, `/api/logcfg`, `/api/sim` | Ghép giờ thực, đọc mẫu, xem sự kiện, cấu hình ghi, thử lỗi |
| `/ctrl` | `/api/ctrl`, `/api/lab`, `/api/tmr` | Máy trạng thái bơm, chống dội, so sánh timer |

Ví dụ đọc mã khi nhận `/api/ctrl?cmd=start`. `handleCtrl()` phân tích tham số, đặt `cmdReq = 1` rồi gọi `updateState()`. Kết quả được đóng gói trong `stateJson()`. HTTP trả `200` cũng có thể đi kèm trạng thái DỪNG và lý do từ chối. Cần đọc nội dung JSON.

<a id="cam-bien"></a>
## 5. Từ DHT11 đến số liệu hiển thị

### 5.1. Tại sao Serial có `raw_t=256` nhưng web hiện `25.6`?

[Uno, dòng 15–40](firmware/uno_dht/src/main.cpp#L15) đọc DHT11 ở D8 khoảng 2 giây một lần. Nó nhân số đo với 10 để lưu vào hai số nguyên 16 bit. Khi ESP32 yêu cầu, `onRequest()` gửi mỗi số theo thứ tự byte cao trước.

| Đại lượng minh họa | Nhân 10 | Hai byte hệ 16 | ESP32 giải mã |
|---|---:|---|---|
| 25,6 °C | 256 | `01 00` | `(1 << 8) \| 0` bằng 256, chia 10 được 25,6 |
| 48,0% | 480 | `01 E0` | `(1 << 8) \| 224` bằng 480, chia 10 được 48,0 |

[`readUno()`](firmware/src/main.cpp#L132) xin 4 byte ở địa chỉ `0x08`. ESP32 dùng SDA 33, SCL 32 theo [`config.h`](firmware/src/config.h#L9). `int16_t &t` và `int16_t &h` là hai tham chiếu. Hàm ghi số đo vào biến của bên gọi và dùng giá trị trả về để báo mã lỗi.

| `code` | Ý nghĩa trong `readUno()` |
|---|---|
| `0` | Đủ 4 byte, số đo trong dải kiểm tra |
| `1` | Yêu cầu I²C không nhận đủ 4 byte |
| `2` | Uno trả `0x7FFF` để báo lỗi đọc DHT hoặc bản mẫu đang giả lập lỗi |
| `3` | Ngoài 0–50 °C hoặc 0–100% độ ẩm |

[`updateSensor()`](firmware/src/main.cpp#L144) có thể giữ giá trị hiển thị cũ cho đến 5 lần đọc lỗi liên tiếp mới đổi sang `NAN`. Tuy nhiên `sensCode` đã thay đổi từ lần lỗi đầu. Máy trạng thái xét mã đó ngay ở lượt kiểm tra kế tiếp. Khi phân tích web phải đọc cả `valid` và `code`.

**Bản tích hợp** có [`readClimate()`](hardware/esp32/esp32.ino#L37). Khi còn tìm nguồn, nó ưu tiên Uno qua I²C, rồi thử DHT11 trên GPIO14. Khi đã lấy được mẫu tốt, chương trình giữ nguồn đó để lần lỗi sau không bị che bởi nguồn còn lại. [`sensorInputValid()`](hardware/esp32/esp32.ino#L150) yêu cầu cả hai số hữu hạn, đúng dải và mẫu tốt gần nhất tối đa 6 giây tuổi. Nếu lần đọc mới thất bại, vòng lặp đặt hai biến về `NAN` ngay. Mốc 6 giây còn giúp phát hiện dữ liệu cũ.

### 5.2. Ba nơi lưu dữ liệu

| Nơi lưu | Tồn tại bao lâu | Dùng để làm gì |
|---|---|---|
| RAM, gồm biến trạng thái và bộ đệm vòng | Mất khi chương trình khởi động lại | Xử lý nhanh, nhớ mã lệnh gần đây và mẫu chưa gửi ở bản hỗ trợ |
| NVS và LittleFS trên ESP32 mẫu | Giữ qua lần khởi động thông thường | NVS lưu cấu hình, số phiên khởi động. LittleFS lưu `/log.bin` và `/events.csv` |
| SQLite trên máy tính | Còn trên ổ đĩa sau khi đóng ứng dụng | Tra cứu bản tin, lệnh, ACK, lịch sử thao tác và quyết định tự động |

[`setupLogger()`](firmware/src/main.cpp#L294) đọc cấu hình cũ, tăng `bootNo` và mở nhật ký. Nếu chưa có cấu hình, ghi định kỳ mặc định tắt, chu kỳ 5 giây. [`logSample()`](firmware/src/main.cpp#L236) **đọc lại Uno** khi tới kỳ ghi. Vì vậy bản ghi có thể lệch thời điểm với giá trị hiển thị. Ghi dừng ở 20.000 mẫu, mỗi mẫu 12 byte. [`logEvent()`](firmware/src/main.cpp#L204) ghi sự kiện, chuyển qua MQTT khi đã kết nối và tạo lại tệp sự kiện khi tệp cũ vượt 16 KiB.

Dòng Serial kiểu `boot#28 ... raw_t=256 ... valid=1` được tạo trong `logSample()`. Cầu nối USB của dashboard mới đợi JSON có trường `type`, `dev`, `src`, `pump` và `fan`. Đây là lý do có thể thấy số đo trong terminal trong khi web vẫn chờ nhận dạng thiết bị.

<a id="bom"></a>
## 6. Máy trạng thái bơm và giới hạn 20 giây

### Cách đọc `updateState()`

Trong [bản HTTP](data/src/main.cpp#L427) và [bản mẫu có MQTT](firmware/src/main.cpp#L472), `pst` là trạng thái, `cmdReq` là yêu cầu đang chờ, `stSince` là thời điểm chuyển trạng thái, `coolUntil` là thời điểm hết nghỉ. `duty` là mức đặt, còn `outDuty` là mức phần mềm yêu cầu xuất ra.

1. Đọc `now = millis()`. Kiểm tra lỗi cảm biến, hoặc lệnh sai định dạng khi đang chạy. Khi chuyển LỖI thì xóa yêu cầu đang chờ.
2. Nếu đang chạy và `now - stSince >= runLimit * 1000UL` thì về DỪNG và đặt thời gian nghỉ. Ở LỖI ít nhất 3 giây và cảm biến đã tốt thì bản mẫu tự về DỪNG.
3. Xử lý lệnh còn lại. `cmdReq == 2` là dừng, `cmdReq == 1` là xin chạy. Từ chối chạy khi đang chạy, đang lỗi, còn thời gian nghỉ hoặc thiếu số đo hợp lệ. Bản MQTT kiểm tra thêm `safeLock`.
4. Tính mức xuất. Ngoài CHẠY, mức yêu cầu là 0. Trong CHẠY, bơm được mồi 100% mặc định 300 ms rồi về mức đặt. [`pumpWrite()`](firmware/src/main.cpp#L432) đảo PWM vì bản mẫu giữ GPIO15 thấp và coi GPIO17 thấp là bật. PWM mặc định 100 Hz, 10 bit.

Ví dụ đặt 20 giây và bắt đầu tại `millis() = 4300`. Tới `24299` mới trôi qua 19.999 ms. Tới `24300` đã đủ 20.000 ms nên lượt kiểm tra này chuyển sang DỪNG. Lệnh chạy mới khi đang chạy đi vào `reject()`, không đặt lại `stSince`. Cấu hình thực tế có thể đã được lưu từ lần trước trong [`setupCtrl()`](firmware/src/main.cpp#L733).

### Cùng một yêu cầu trong các bản khác nhau

| Điều kiện | Mô phỏng [`sim_esp32.js`](app/tools/sim_esp32.js#L101) | Mã tích hợp [`MotorControl.h`](hardware/esp32/MotorControl.h) |
|---|---|---|
| Có lệnh chạy hợp lệ | Đặt `s.pst = 1` qua `setState`, tạo `setTimeout` | `start()` chuyển `phase` sang `RUN` và lưu `started` |
| Kiểm tra hạn | [Bộ hẹn giờ](app/tools/sim_esp32.js#L142) và [`safety()`](app/tools/sim_esp32.js#L31) | So sánh với giới hạn đặt và `PUMP_MAX_RUN_MS = 20000` |
| Mất dữ liệu cảm biến khi đang chạy | `stopPump(..., true)` chuyển LỖI | `stop(..., true)` chuyển FAULT, tắt quạt |
| Dừng khi đang chạy | Hủy hẹn giờ, chuyển DỪNG và bắt đầu nghỉ | Tắt đầu ra, tính thời gian nghỉ, hủy hẹn giờ nếu còn |
| Mất kết nối | Trong kịch bản mạng, chương trình vẫn chạy đến hạn nếu không có lỗi khác | `update()` khóa cả hai tải khi phát hiện mất liên lạc, nên có thể dừng sớm hơn 20 giây |

Trong [`esp32.ino` dòng 161](hardware/esp32/esp32.ino#L161), `updateState(now)` gọi `motors.update(...)`. Khi bắt đầu chạy, nó lấy giới hạn nhỏ hơn giữa cấu hình và 20 giây, trừ thời gian đã trôi, rồi đặt `esp_timer_start_once`. Nếu không đặt được hẹn giờ, chương trình báo lỗi. [`cutPump()`](hardware/esp32/esp32.ino#L157) hạ chân điều khiển kể cả khi vòng lặp chưa cập nhật xong trạng thái. Đây là cơ chế trong firmware, chưa có số đo trễ vật lý từ mạch.

[Định nghĩa chân của bản tích hợp](hardware/esp32/esp32.ino#L13) gán bơm J9 cho GPIO5/17 và quạt J10 cho GPIO23/22. `setup()` đặt bốn ngõ ra thấp. Khi chạy, chương trình đưa ngõ IN1 tương ứng lên cao. Đây là mô tả mã nguồn. Hai bản dùng sơ đồ điều khiển khác nhau, vì vậy tránh lấy mức bật hoặc số GPIO của bản mẫu để giải thích bản tích hợp.

<a id="ngat"></a>
## 7. Ngắt ngoài khác với kiểm tra thời gian và ngưỡng ra sao?

[`onButton()`](firmware/src/main.cpp#L580) được gắn bằng `attachInterrupt(PIN_BUTTON, onButton, CHANGE)`. Mỗi lần GPIO4 đổi mức, ISR tăng `btnCalls`. Cạnh lên lưu `btnRiseUs`, cạnh xuống tăng `btnFall`. Khi chân đã nhả đủ lâu và cách lần bấm được nhận trước đủ lâu, hàm mới tăng `btnCnt`. Khoảng lọc mặc định `50000 µs = 50 ms`. Các biến chia sẻ có `volatile` vì ISR có thể thay đổi chúng giữa hai lần đọc trong vòng lặp.

**Nếu thầy hỏi bấm 10 lần**, hãy phân biệt số lần ISR được gọi, số cạnh xuống và số lần bấm hợp lệ. Vì ngắt cả hai cạnh, một lần nhấn rồi nhả có thể tạo hai lần ISR ngay cả khi không dội. So sánh `btnCnt` với 10 lần bấm thật ở hai mức chống dội 0 và 50 ms. Chỉ báo cáo số đã đo. ISR hiện tại cập nhật cả đếm và mốc thời gian, chưa gắn trực tiếp làm nút dừng bơm.

[`cpuBusyTest()`](firmware/src/main.cpp#L612) cố tình đọc I²C trong 5 giây để kiểm tra ISR khi CPU bận. [`handleLab()`](firmware/src/main.cpp#L717) từ chối yêu cầu thử bận khi đang chạy bơm. [`onTimer()`](firmware/src/main.cpp#L652) và [`updateLoopTimer()`](firmware/src/main.cpp#L669) so sánh khoảng thời gian giữa các lần kích hoạt bằng ngắt timer với kiểm tra trong vòng lặp. Một bên do timer kích hoạt, bên kia phải chờ đến lượt chạy mã. Cả hai phục vụ thí nghiệm trên trang `/ctrl`. Giới hạn chạy bơm và điều kiện nhiệt độ quạt là hai cơ chế phần mềm riêng.

<a id="topic"></a>
## 8. MQTT trong dự án

Mosquitto là **broker**, tức máy chủ chuyển bản tin theo tên chủ đề. **Publish** là phát bản tin lên một topic. **Subscribe** là đăng ký nhận các bản tin phù hợp. **Payload** là nội dung. Ví dụ topic `vju/nhakinh/sim-01/cmd` mang payload `{"cmd":"start","cmd_id":"...","src":"manual"}`.

| Đuôi topic | Chiều chính | Ý nghĩa |
|---|---|---|
| `status` | Thiết bị → ứng dụng | `online` hoặc `offline`, lưu trạng thái gần nhất tại broker |
| `telemetry` | Thiết bị → ứng dụng | Nhiệt ẩm, cờ hợp lệ, trạng thái tải, bộ đếm |
| `event` | Mẫu hoặc mô phỏng → ứng dụng | Sự kiện thay đổi trạng thái hay sự cố khi còn mạng |
| `cmd` | Ứng dụng → thiết bị | Lệnh điều khiển có mã, nguồn và tham số |
| `ack` | Thiết bị → ứng dụng | Kết quả xử lý và lý do, có cùng `cmd_id` |

[`server.js`](app/server.js#L102) đăng ký `vju/nhakinh/+/telemetry` cùng bốn loại còn lại. Dấu `+` đại diện một cấp tên thiết bị. Bộ lọc `vju/nhakinh/sim-01/#` bao gồm các nhánh con của thiết bị mô phỏng. Dịch vụ cũng nghe `cmd` để lưu lịch sử rồi thoát nhánh đó, tránh biến lệnh vừa thấy thành lệnh mới.

- **QoS 1** được dùng khi máy chủ phát lệnh. Bản tin có thể tới lại nên bên nhận ghi nhớ mã lệnh. **QoS 0** dùng cho nhiều bản tin đo định kỳ, không có xác nhận giao nhận MQTT cho từng tin.
- **Retain** giúp bên mới đăng ký đọc trạng thái gần nhất. Lệnh chạy được phát không đặt retain. Cầu USB và phần nhận Wi-Fi của firmware tích hợp còn bỏ qua gói lệnh bị đánh dấu retained.
- **Last Will** là tin `offline` broker phát khi phát hiện mất kết nối bất thường. Phát hiện cần thời gian, nên ứng dụng kiểm tra thêm tuổi của telemetry. Trạng thái `online` một mình chưa đủ để cho chạy bơm.
- **TLS** dùng chứng chỉ để xác minh broker và bảo vệ đường truyền MQTT. [`mqtt/acl`](mqtt/acl) quy định dịch vụ được phát lệnh và từng thiết bị chỉ được đọc lệnh, ghi dữ liệu đúng nhánh của mình. [`app/auth.js`](app/auth.js#L7) kiểm tra quyền người dùng web theo `viewer`, `operator` và `admin`. Mở khóa và tạo sự cố cần quyền quản trị.

<a id="mqtt"></a>
## 9. Đọc MQTT trong `firmware/src/main.cpp` theo thứ tự chạy

1. [`setupWiFi()`, 1138](firmware/src/main.cpp#L1138) tạo mạng riêng và thử tham gia mạng phòng nếu có `STA_SSID`. Nếu tên mạng này trống, `updateMqtt()` trả về ngay. Web trên bo vẫn có thể hoạt động.
2. [`setupMqtt()`, 1126](firmware/src/main.cpp#L1126) gắn chứng chỉ CA, địa chỉ broker, cổng, hàm nhận `onMqtt`, bộ đệm gói 1024 byte và keepalive 15 giây. `mqtt.setCallback(onMqtt)` lưu hàm để gọi về sau.
3. [`mqttConnect()`, 1042](firmware/src/main.cpp#L1042) tạo mã client, đăng ký Last Will, kết nối, công bố `online` và đăng ký nhận `/cmd`. Kết nối thành công đặt `teleNow = true` để sớm gửi trạng thái.
4. [`updateMqtt()`, 1060](firmware/src/main.cpp#L1060) chạy mỗi vòng. Khi đến kỳ hoặc `teleNow` bật, nó tăng `seqNo`. Nếu chưa kết nối được, nó đệm số đo. Khi Wi-Fi sẵn sàng mà MQTT chưa vào, nó giới hạn nhịp thử lại khoảng 5 giây. Khi đã kết nối, `mqtt.loop()` xử lý giao thức và có thể gọi `onMqtt()`.
5. [`onMqtt()`, 981](firmware/src/main.cpp#L981) đọc đúng `len` byte từ payload. Tách `cmd_id` và `src`, đổi đúng/sai thành 1/0, tìm mã trùng trong 16 mục gần nhất. Nếu trùng, hàm gửi phản hồi rồi thoát.
6. Với lệnh mới, kiểm tra xung đột tự động. [`setFrom()`](firmware/src/main.cpp#L816) xử lý LED, nhạc, bí danh `pump`. [`extFrom()`](firmware/src/main.cpp#L950) xử lý khóa, thời hạn quạt, chu kỳ và dữ liệu thử. [`ctrlFrom()`](firmware/src/main.cpp#L535) phân tích `cmd`, `duty`, `lim`, `cd` và gọi máy trạng thái.
7. Nếu có mã lệnh, [`sendAck()`](firmware/src/main.cpp#L924) gửi `applied` hoặc `rejected` theo `lastRej`. Đặt `teleNow` để vòng tiếp theo phát trạng thái mới. `{"cmd":"stop"}` dừng bơm, còn `{"stop":1}` dừng âm thanh.

**Vì sao có hai cấu trúc nhận lệnh?** [`CmdArgs`](firmware/src/main.cpp#L35) định nghĩa cách lấy số lượng, tên và giá trị tham số. `WebArgs` lấy từ URL, còn [`JsonArgs`](firmware/src/main.cpp#L883) lấy từ hai danh sách tên và giá trị. Hàm điều khiển dùng giao diện chung nên không phải viết lại toàn bộ quy tắc cho HTTP và MQTT.

**Điểm cần lưu ý khi ghép các phiên bản.** Dịch vụ hiện gắn `boot`, `seq`, `up_ms` vào lệnh cho `esp32-01`. [Danh sách khóa bản mẫu](firmware/src/main.cpp#L809) và `ctrlFrom()` chưa xử lý ba trường đó. Bản mẫu có thể coi chúng là tham số sai. Bản tích hợp có [`applyDashboard()`](hardware/esp32/esp32.ino#L213) hiểu các trường này. Bởi vậy tên topic giống nhau chưa đảm bảo tương thích.

### Cách đọc một bản telemetry

| Trường | Ý nghĩa thực tế |
|---|---|
| `dev`, `boot`, `seq` | Thiết bị, phiên khởi động, thứ tự mẫu. Ghép cả ba để theo dõi thiếu hoặc trùng |
| `up_ms`, `ts` | Thời gian kể từ khởi động và thời gian lịch nếu có |
| `valid`, `code`, `t`, `h` | Tình trạng số đo, mã lỗi, nhiệt độ và độ ẩm không khí |
| `pump.st`, `pump.el`, `pump.lim` | Trạng thái, số giây đang chạy, giới hạn của một lần chạy |
| `pump.duty`, `pump.out` | Mức đặt và mức phần mềm đang yêu cầu. Bơm dừng vẫn giữ được mức đặt |
| `pump.cd`, `pump.cool`, `pump.msg` | Thời gian nghỉ cấu hình, thời gian nghỉ còn lại, lý do gần nhất |
| `fan.on`, `fan.by`, `fan.lease` | Bật/tắt, điều khiển bởi ai và còn bao nhiêu giây hiệu lực tự động. Mẫu gốc dùng `ledG` thay cho `fan.on` |
| `lock`, `rssi`, `buf`, `replay` | Khóa tải, cường độ tín hiệu nếu có, số liệu bộ đệm và cờ báo mẫu cũ gửi bù |

<a id="ket-noi"></a>
## 10. USB và Wi-Fi trong bản tích hợp

- **USB.** [`usb-mqtt.js`](app/tools/usb-mqtt.js#L15) đọc Serial 115200 theo từng dòng, phân tích JSON, xác minh đúng `esp32-01` và chuyển telemetry, ACK tới broker. Nó ngừng chuyển lệnh khi bản tin gần nhất đã quá 3,5 giây. Mỗi giây cầu nối gửi heartbeat nếu đã nhận dạng thiết bị và còn kết nối broker. [`linkUp()`](hardware/esp32/Transport.h#L63) yêu cầu bo nhận được heartbeat trong vòng 5 giây.
- **Wi-Fi.** [`Transport.h`](hardware/esp32/Transport.h#L6) chọn MQTT trực tiếp khi có cả hai tệp cấu hình cục bộ. `mqttEvent()` đưa lệnh vào hàng đợi có 6 chỗ. [`loop()`](hardware/esp32/esp32.ino#L535) chỉ lấy khung dưới 1.500 ms tuổi để xử lý. Khi MQTT ngắt, chương trình xóa hàng đợi và báo mất kết nối cho máy trạng thái.
- **Cả hai** gọi `handleDashboard()`. Các lệnh khóa, dừng bơm và tắt quạt được xét trước bước kiểm tra độ mới. Với lệnh mở khóa hoặc bật tải, `boot` phải khớp, `seq` lệch tối đa 4 bản ghi về trước, `up_ms` không quá 4.500 ms tuổi. Điều này giảm nguy cơ áp dụng lệnh cũ sau khi khởi động lại.

[`sendTelemetry()`](hardware/esp32/esp32.ino#L440) tạo trạng thái định kỳ. Phần [đọc RS485](hardware/esp32/esp32.ino#L383) bổ sung dữ liệu từ Arduino như mưa, servo và đèn khi có thông tin mới. Đường I²C đọc 4 byte nhiệt ẩm và luồng RS485 là hai luồng riêng. Đây là mô tả tệp nguồn hiện có, không xác nhận phiên bản đã nạp trên bo.

<a id="quat"></a>
## 11. Ba khái niệm tự động dễ nhầm

| Cơ chế | Nằm ở đâu | Quyết định |
|---|---|---|
| Đèn báo nhiệt | [`updateSensor()`](firmware/src/main.cpp#L144) của ESP32 mẫu | Nếu bật `autoMode`, mặc định đèn đỏ bật từ 30 °C, tắt khi còn 29 °C hoặc thấp hơn. LED xanh lấy giá trị ngược lại |
| Quạt thông gió | [`runRule()`](app/server.js#L231) và [`evaluate()`](app/rules.js#L20) | Từ 30 °C đề xuất bật, từ 28 °C trở xuống đề xuất tắt, ở giữa giữ trạng thái trước |
| Bơm | Máy trạng thái tại thiết bị | Nhận yêu cầu chạy và tự dừng theo thời gian, lệnh dừng hoặc điều kiện lỗi. Chưa có luật tưới theo độ ẩm đất |

Chạy thử quạt qua dữ liệu 31 → 29 → 27 °C. Nếu quạt ban đầu tắt, kết quả lần lượt là bật → giữ bật → tắt, miễn đủ thời gian tối thiểu 10 giây giữa các lệnh đổi trạng thái. Nếu bắt đầu ở 29 °C và trước đó đang tắt, quạt giữ tắt. Sự phụ thuộc vào trạng thái trước tạo ra dải trễ.

Luật bỏ qua số đo lỗi, quá cũ hoặc thiết bị khóa. Khi đang tự động bật, dịch vụ dự kiến gia hạn khoảng mỗi 30 giây theo bản tin mới. Thiết bị mô phỏng tắt quạt nếu lệnh tự động hết hạn 90 giây. Tắt quạt bằng tay khi đang tự động cũng đưa dịch vụ về chế độ thủ công. Các ngưỡng trong bài là tham số minh họa thuật toán.

<a id="do-thi"></a>
## 12. Mất mạng, mất điện và cách vẽ đồ thị

[`beginScenario()`](app/tools/sim_esp32.js#L160) chỉ tác động tới thiết bị ảo. Broker và máy chủ web vẫn chạy.

| Kịch bản | Điều xảy ra với số đo | Tín hiệu trên web |
|---|---|---|
| Mạng chập chờn | Nhiều lần mất và nối lại, RSSI mô phỏng yếu đi | Có thể thấy nhiều đoạn ngắn gửi bù |
| Mất mạng | Vẫn sinh mẫu, lưu tối đa 30 mẫu. Đầy thì bỏ mẫu cũ nhất | Khi quay lại, mẫu cũ mang `replay:1` và được vẽ bằng nét đứt |
| Mất điện | Dừng đo, xóa đệm, hủy hẹn giờ, tắt hai tải. Khi có điện lại tăng `boot` và đặt lại `seq` | Khoảng trống màu đỏ, hai tải bị khóa, không tự chạy tiếp |

Với `sim-01` mặc định 2 giây/mẫu, 30 mẫu chứa khoảng 60 giây nếu chỉ có mẫu định kỳ. [Bản ESP32 mẫu](firmware/src/main.cpp#L862) mặc định 5 giây/mẫu nên cùng dung lượng tương đương khoảng 150 giây. Những lần phát thêm sau lệnh có thể làm đầy đệm sớm hơn. Bản mẫu gửi bù tối đa 5 mẫu mỗi lượt `loop()`. Bản tích hợp USB/Wi-Fi hiện không có bộ đệm ứng dụng tương đương.

[`server.js`](app/server.js#L112) ghi gói gốc vào SQLite trước khi phân tích. Với `replay`, nó đưa mẫu vào lịch sử rồi kết thúc xử lý. Nhờ vậy một số đo nóng cũ không tự bật quạt lúc mạng hồi phục. [`sampleTime()`](app/server.js#L70) dùng thời điểm `ts` nếu hợp lệ và cách giờ nhận dưới một giờ, nếu thiếu thì dùng giờ nhận. Mẫu gửi bù rút gọn từ ESP32 mẫu thiếu `ts` nên có thể tập trung gần thời điểm kết nối lại.

[`history.js`](app/public/history.js#L2) giữ tối đa 1.440 mẫu. [`canJoin()`](app/public/history.js#L19) ngăn nối hai điểm qua lần khởi động khác, khoảng mất điện hoặc khoảng cách lớn hơn 2,4 lần chu kỳ. [`plot.js`](app/public/plot.js#L68) bỏ giá trị thiếu, vẽ nét đứt cho đoạn có mẫu gửi bù và đường bậc thang cho trạng thái tải.

<a id="tep"></a>
## 13. Bản đồ các tệp còn lại

| Tệp hoặc thư mục | Vai trò |
|---|---|
| [`local.mjs`](local.mjs#L175) | Khởi động broker, Node.js và mô phỏng. Cầu nối chỉ chạy ở chế độ USB. Phần lớp học chỉ khởi động khi có đủ tệp `lab_nhom`. Bản hiện tại tìm ACL trong `mqtt` trước |
| [`app/mqtt-store.js`](app/mqtt-store.js) và [`app/app-db.js`](app/app-db.js) | Lưu bản tin thô, các bảng `commands`, `audit`, `rule_log` và `settings` |
| [`index.html`](app/public/index.html), [`dashboard.css`](app/public/dashboard.css), [`dashboard.js`](app/public/dashboard.js), [`ui-state.js`](app/public/ui-state.js) | Bố cục, giao diện, hành động nút, xử lý kết nối và trạng thái điều khiển |
| [`twin.js`](app/public/twin.js) | Đọc cùng trạng thái để hiển thị mô hình 3D. Bình nước là mô phỏng. Nhấn vào mô hình chỉ để xem |
| [`app/test`](app/test), [`seq-report.js`](app/tools/seq-report.js), [`outage-test.js`](app/tools/outage-test.js) | Kiểm thử, thống kê mẫu mất, trùng và gửi bù theo mã bản ghi, thử gián đoạn |
| [`mqtt`](mqtt), [`docs/uml`](docs/uml) | Cấu hình Mosquitto, quyền topic và sơ đồ kiến trúc |
| [`sleep/src/main.cpp`](sleep/src/main.cpp#L53) | Bài riêng về ngủ sâu, mặc định 20 giây, dùng nhiệt độ trong chip. Khoảng ngủ này độc lập với hạn bơm |

Bản `firmware` có MQTT đọc `secrets.h` từ [`config.h`](firmware/src/config.h#L22). Tại thời điểm đối chiếu, thư mục chỉ có tệp ví dụ. Bản `data` đã được biên dịch độc lập. Chạy dashboard mô phỏng không cần biên dịch hai bản này và không yêu cầu đưa thông tin đăng nhập vào bài trình chiếu.

<a id="on-tap"></a>
## 14. Tự kiểm tra trước khi trình bày

1. **Vì sao báo online mà bơm vẫn không chạy?** Kiểm tra thiết bị đã chọn, quyền, tuổi telemetry, `valid`, `code`, `lock`, `pump.st`, `pump.cool` và `reason`. Máy chủ áp dụng ngưỡng 4 giây với bo thật và 15 giây với mô phỏng cho các lệnh cần dữ liệu mới.
2. **Thời gian 20 giây tính từ lúc nào?** Từ khi thiết bị nhận chạy hợp lệ và chuyển trạng thái. Trang web ước tính tiến độ từ `pump.el` cùng tuổi bản tin.
3. **Vì sao lần bấm sau chưa chắc tạo lệnh MQTT?** Trình duyệt kiểm tra `controlAllowed()` trước khi gọi HTTP. Máy chủ cũng có quyền từ chối trước khi gửi. Nếu lệnh đến được thiết bị, máy trạng thái còn kiểm tra lần cuối.
4. **Ai có quyền dừng khi web mất kết nối?** Chính chương trình quản lý đầu ra. Mô phỏng có hẹn giờ, firmware tích hợp còn có điều kiện khóa khi mất liên lạc.
5. **Có thể kết luận tưới đủ nước từ `pump.out=100` không?** Chưa. Mã này biểu thị yêu cầu đầu ra. Để đánh giá tưới đủ cần thêm phép đo thực tế.

[Quay lại lời thuyết trình 5 phút](THUYET-TRINH-5-PHUT.md)
