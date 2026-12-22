# Thuyết trình nhà kính IoT trong 5 phút

**Câu hỏi mở đầu** — Nếu em bấm chạy bơm rồi nhà kính mất mạng, ai sẽ tắt bơm sau 20 giây?

Dùng một lần tưới để giải thích từ giao diện đến thiết bị. Phần trích dẫn là lời có thể nói trực tiếp. Những dòng in nghiêng là thao tác của người trình bày. [Tài liệu đọc mã chi tiết](GIAI-THICH-CODE.md) dành cho lúc chuẩn bị và trả lời câu hỏi.

## Chuẩn bị trước giờ trình bày

- Mở [dashboard nhà kính](http://127.0.0.1:3001/). Nếu chưa chạy web, mở terminal trong thư mục gốc của repo và chạy `node local.mjs`. Chờ dòng `[sim-01] online`.
- Đăng nhập bằng tài khoản quản trị của bản mô phỏng để dùng nút tạo sự cố. Chọn **Mô phỏng · sim-01** và kiểm tra nhiệt độ, độ ẩm đã hiện. Để quạt ở **Thủ công**. Nếu mô phỏng đang khóa, chọn **Mở khóa** ở đầu trang khi dữ liệu đã hợp lệ.
- Trong **Điều khiển nhanh**, bấm nút cài đặt ở bên phải **Máy bơm**. Kiểm tra 50%, tối đa 20 giây, nghỉ 10 giây. Nếu cần chỉnh, nhấn **Lưu cấu hình bơm** rồi chờ xác nhận. Chọn biểu đồ **Bơm & quạt** và khoảng **2 phút**.
- Mở sẵn các thẻ mã trong bảng sau. Dùng Ctrl+G trong VS Code để đến số dòng. Chỉ chuyển sang mã sau khi khán giả đã thấy bơm chạy.

| Thẻ | Dòng cần chỉ | Một câu giải thích |
|---|---|---|
| [`app/server.js`](app/server.js#L187) | 187 và 210 | Máy chủ tạo mã lệnh và dùng mã đó để ghép phản hồi |
| [`app/tools/sim_esp32.js`](app/tools/sim_esp32.js#L137) | 137–147 và 160 | Đây là thiết bị ảo đang thực sự chạy trong demo |
| [`firmware/src/main.cpp`](firmware/src/main.cpp#L1211) | 1211, 472, 981 | Vòng lặp của bản ESP32 mẫu, máy trạng thái và hàm nhận MQTT |
| [`app/rules.js`](app/rules.js#L8) | 8–15 | Hai ngưỡng điều khiển quạt và thời hạn của lệnh tự động |
| [`MotorControl.h`](hardware/esp32/MotorControl.h#L7) | `PUMP_MAX_RUN_MS` | Mã tích hợp cho bo thật giới hạn mỗi lần chạy ở 20.000 ms |

## Kịch bản nói và thao tác

### 0:00–0:35 · Đặt bài toán

*Để màn hình ở dashboard, chỉ vào tên thiết bị, nhiệt độ, độ ẩm và trạng thái bơm.*

> Em chào thầy và các bạn. Giả sử em vừa bật máy bơm tưới cây thì mạng bị ngắt. Lúc đó, ai sẽ tắt bơm sau 20 giây?
>
> Đây là bài toán nhóm em giải quyết trong hệ thống nhà kính. Hôm nay em sẽ dùng thiết bị ảo sim-01 để trình bày cách gửi lệnh, giới hạn thời gian chạy và kiểm tra dữ liệu sau khi kết nối lại. Nhiệt độ và độ ẩm trên màn hình này do chương trình mô phỏng tạo ra.

### 0:35–1:15 · Theo đường đi của một lệnh

*Chỉ vào nút Chạy bơm, sau đó mở `server.js` tại `issueCommand()`. Chưa nhấn chạy.*

```text
Trình duyệt ── HTTP ──► Node.js ── MQTT ──► Mosquitto ──► sim-01
Trình duyệt ◄── SSE ─── Node.js ◄── MQTT ── Mosquitto ◄── ACK và số đo
```

> Khi em nhấn Chạy bơm, trình duyệt gửi yêu cầu tới máy chủ Node.js. Máy chủ kiểm tra quyền người dùng và độ mới của dữ liệu. Nếu đủ điều kiện, hàm issueCommand tạo một mã riêng gọi là cmd_id rồi gửi lệnh qua MQTT.
>
> Mosquitto là nơi trung chuyển bản tin. Thiết bị đăng ký nhận lệnh trên kênh cmd và phản hồi trên kênh ack. Máy chủ so khớp mã lệnh và tên thiết bị để biết phản hồi thuộc lần bấm nào. Sau đó web nhận cập nhật qua một kết nối tên là SSE.

### 1:15–2:00 · Cho bơm chạy và thử mất mạng

*Quay lại web. Trong thanh điều hướng, vào **Mô phỏng → Thử sự cố trên sim-01**, chọn thời lượng **10 giây**. Bấm **Chạy bơm** và chờ trạng thái CHẠY. Khi bộ đếm khoảng 3 giây, bấm **Mất mạng**. Chọn **Xem biểu đồ** để quay về đồ thị. Để bơm tự dừng trong lần thử này.*

> Bơm đã chuyển từ DỪNG sang CHẠY. Em vừa ngắt kết nối MQTT của thiết bị ảo trong 10 giây. Lúc này, màn hình có thể giữ giá trị cuối hoặc báo thiết bị ngoại tuyến. Vì vậy em sẽ đợi dữ liệu mới trước khi kết luận trạng thái của bơm.
>
> Thiết bị ảo vẫn đo và tự đếm thời gian. Khi mạng trở lại, các mẫu lưu tạm được gửi bù. Đến khoảng giây thứ 20, bơm chuyển về DỪNG và bắt đầu nghỉ 10 giây.

*Chỉ vào đồ thị và **Nhật ký hoạt động**. Nêu số mẫu thực tế hiển thị. Sau khi thấy sự kiện dừng, mở **Lệnh gần đây** và chỉ trạng thái **Đã xác nhận**.*

> Lệnh chạy được xác nhận ngay khi thiết bị chấp nhận lệnh. Còn việc hoàn thành chu kỳ tưới được xác định sau đó từ trạng thái và nhật ký dừng. Đó là hai thời điểm khác nhau.

### 2:00–3:00 · Giải thích đoạn code quan trọng nhất

*Mở `sim_esp32.js` dòng 142. Sau đó mở `firmware/src/main.cpp` dòng 1211, rồi dòng 472.*

> Trong demo, setTimeout đặt lịch dừng ngay khi thiết bị ảo nhận lệnh chạy. Một hàm khác tên là safety cũng kiểm tra thời gian đã trôi qua, lỗi cảm biến và khóa.
>
> Đây là cách cùng bài toán được viết bằng C++ trong firmware mẫu. setup chạy một lần để khởi tạo. Sau đó loop lặp liên tục. Mỗi vòng đều gọi updateState, nên trong lúc bơm chạy chương trình vẫn có cơ hội nhận lệnh dừng và kiểm tra lỗi.
>
> Điều kiện quan trọng là lấy thời điểm hiện tại trừ thời điểm bắt đầu rồi so sánh với giới hạn. Nếu dùng delay 20 giây ngay tại đây, các bước kiểm tra tiếp theo trong vòng lặp cũng phải đợi.

*Chỉ vào đúng biểu thức trong `updateState()`.*

```cpp
now - stSince >= runLimit * 1000UL
```

> runLimit tính bằng giây, millis trả về mili giây, nên cần nhân 1.000. Bản mẫu mặc định 15 giây. Mô phỏng em vừa trình bày đặt 20 giây. Trong mã tích hợp cho bo thật, MotorControl giới hạn tối đa 20.000 mili giây và có thêm hẹn giờ cắt đầu ra bơm.

### 3:00–3:40 · Quạt tự động và trạng thái LỖI

*Mở `app/rules.js` dòng 8. Chỉ vào `onAt` và `offAt`. Nếu còn thời gian, dùng bài thử 31 → 29 → 27 °C ở cuối tài liệu.*

> Với quạt, nhóm dùng hai ngưỡng. Từ 30 độ, hệ thống đề xuất bật. Khi giảm xuống 29 độ, quạt đang bật sẽ tiếp tục chạy. Đến 28 độ hoặc thấp hơn, hệ thống đề xuất tắt. Khoảng trễ hai độ giúp tránh bật tắt liên tục khi nhiệt độ dao động gần ngưỡng.
>
> Với bơm, ngoài DỪNG và CHẠY còn có LỖI. Nếu đang chạy mà cảm biến báo lỗi, mô phỏng tắt đầu ra và chuyển sang LỖI. Hết thời gian chạy bình thường thì về DỪNG. Hai trường hợp này cần hiển thị riêng để người vận hành biết lý do.

### 3:40–4:30 · So sánh mất mạng và mất điện

*Quay lại web. Chọn **Môi trường**. Đợi kịch bản trước kết thúc, kiểm tra bơm đã dừng, rồi chọn **10 giây → Mất điện**. Sau khi kết nối lại, chỉ vào vùng trống, số `boot` và trạng thái khóa.*

> Em vừa thử sự cố thứ hai. Khi mất mạng, thiết bị còn hoạt động nên có thể đo và lưu tạm. Những đoạn nét đứt là dữ liệu gửi bù. Khi mô phỏng mất điện, thiết bị dừng đo, nên biểu đồ để trống khoảng đó.
>
> Nếu vẽ nhiệt độ về 0 độ C, người xem sẽ hiểu sai rằng đã có một phép đo bằng 0. Ở đây ta hoàn toàn thiếu phép đo. Khi có điện trở lại, mã phiên khởi động thay đổi, bơm và quạt đều tắt, hệ thống khóa hai tải và không tự chạy lại lệnh cũ.

### 4:30–5:00 · Trả lời câu hỏi mở đầu

*Để màn hình ở đồ thị có hai vùng sự cố. Kết thúc bằng kết quả và giới hạn của phép thử.*

> Quay lại câu hỏi ban đầu, nơi chịu trách nhiệm dừng bơm là chương trình tại thiết bị. Trang web gửi yêu cầu và hiển thị phản hồi. Hôm nay em đã minh họa bằng mô phỏng cách hệ thống giới hạn thời gian, phân biệt mất mạng với mất điện và kiểm tra lệnh đã được xác nhận hay chưa.
>
> Để đánh giá khả năng tưới thực tế, bước tiếp theo là đo lưu lượng nước và kiểm tra đầu ra trên phần cứng. Em xin cảm ơn thầy và các bạn.

## Nếu muốn minh họa thêm

Chỉ thực hiện trên **`sim-01`** với quyền quản trị. Dùng **Công cụ kỹ thuật · MQTT & JSON → Gửi lệnh JSON** ở cuối trang. Mỗi dòng trong bảng là một lần gửi riêng.

| Muốn chứng minh | Thao tác và kết quả dự kiến |
|---|---|
| Quạt tự bật | Chọn **Quạt thông gió → Tự động** rồi gửi `{"testT":31}`. Đợi quạt bật và xem nhật ký quyết định |
| Quạt giữ trạng thái | Gửi `{"testT":29}`. Quạt đang bật tiếp tục chạy vì nhiệt độ nằm giữa hai ngưỡng |
| Quạt tự tắt | Khi đã qua ít nhất 10 giây từ lệnh bật, gửi `{"testT":27}` rồi chờ bản tin mới. Xem quạt tắt |
| Trả về dữ liệu mô phỏng | Gửi `{"testT":null}` rồi chọn **Thủ công**. Ô **Ngưỡng** ở phần đèn chỉ chỉnh tự động LED |
| Lỗi cảm biến | Khi bơm đang CHẠY, gửi `{"testFault":1}`. Quan sát LỖI và đầu ra về 0. Gửi `{"testFault":0}`, đợi dữ liệu hợp lệ, bấm **Xác nhận lỗi** và chờ hết thời gian nghỉ |
| Mạng vẫn mất khi hết 20 giây | Chạy một lượt mới, đến giây thứ 3 chọn **Mất mạng 20 giây**. Sau khi kết nối lại, xem mẫu gửi bù trên đồ thị **Bơm & quạt** và trạng thái DỪNG. Sự kiện dừng khi ngoại tuyến có thể thiếu trong nhật ký vì mô phỏng chỉ đệm telemetry |

## Số liệu dự phòng nếu không thể demo trực tiếp

Dữ liệu này thuộc **một lượt chạy mô phỏng trước đó** trong SQLite ngày 22/12/2026. Kịch bản cũ mất mạng 8 giây. Kịch bản trực tiếp ở trên chọn 10 giây theo danh sách thời lượng hiện có trên web.

| Giờ UTC máy chủ nhận | Quan sát |
|---|---|
| 00:38:19.852 | Bơm chuyển DỪNG → CHẠY với công suất mô phỏng 50% |
| 00:38:21.324 | Một lệnh chạy khác bị từ chối vì đang chạy |
| 00:38:21.897 | Mất mạng mô phỏng |
| 00:38:29.911 | Gửi bù xong 4 mẫu, bỏ 0 mẫu |
| 00:38:39.865 | Bơm chuyển CHẠY → DỪNG |

Hai sự kiện cách nhau **20,013 giây** theo thời gian nhận của máy chủ. Mạng đã phục hồi trước giây thứ 20 trong lượt này. Không dùng chênh lệch 13 ms để kết luận về độ chính xác của mạch công suất.

## Câu hỏi thầy có thể hỏi

| Câu hỏi | Câu trả lời ngắn |
|---|---|
| Vì sao dùng MQTT khi đã có HTTP? | HTTP phục vụ yêu cầu từ trình duyệt. MQTT giúp máy chủ và nhiều thiết bị trao đổi theo từng topic. SSE đưa thay đổi từ máy chủ lên trang đang mở. |
| Các topic gồm những gì? | `cmd` nhận lệnh, `ack` trả kết quả, `telemetry` báo số đo và trạng thái, `event` ghi sự kiện, `status` báo online hoặc offline. |
| Nếu bấm chạy lần nữa thì sao? | Giao diện khóa nút CHẠY khi đang chạy. Nếu lệnh mới vẫn đến thiết bị, nó bị từ chối và không kéo dài thời gian. Mã lệnh trùng trong danh sách nhớ được trả về `duplicate`. |
| Nếu không nhận được ACK? | Sau thời gian chờ mặc định 5 giây, dịch vụ báo chưa xác nhận. Phải đối chiếu telemetry mới và nhật ký trước khi kết luận. |
| Ngắt ngoài nằm ở đâu? | `onButton()` ở [`data/src/main.cpp` dòng 525](data/src/main.cpp#L525) hoặc [`firmware/src/main.cpp` dòng 580](firmware/src/main.cpp#L580). Nó đếm cạnh và chống dội theo thời gian. Giới hạn chạy dùng thời gian, còn ngưỡng quạt là luật phần mềm. |
| Lấy nhiệt độ nào khi demo? | `sim-01` sinh dữ liệu giả lập. ESP32 mẫu nhận số đo DHT11 từ Uno qua I²C. Bản tích hợp có thêm đường đọc DHT11 ở GPIO14. |
| Bơm có tự tưới theo độ ẩm đất chưa? | Chưa. Demo đang dùng nhiệt độ và độ ẩm không khí. Bơm nhận lệnh chạy có giới hạn. Luật 30/28 °C áp dụng cho quạt. |
| Bơm, quạt có thật sự quay không? | ACK và telemetry xác nhận trạng thái phần mềm. Cần kiểm chứng độc lập bằng quan sát, cảm biến dòng, tốc độ hoặc lưu lượng. |

## Bản rút gọn khi chỉ có một phút

*Mở dashboard, chọn sim-01. Bấm **Chạy bơm** ngay sau câu hỏi đầu tiên.*

> Em chào thầy và các bạn. Nếu em bật bơm rồi mất mạng, ai sẽ tắt bơm sau 20 giây?
>
> Trên màn hình là thiết bị mô phỏng sim-01. Khi em nhấn chạy, máy chủ tạo mã lệnh và gửi qua MQTT. Thiết bị kiểm tra điều kiện rồi trả lời bằng đúng mã đó. Dòng Đã xác nhận cho biết thiết bị đã nhận chạy. Còn thời gian dừng do chính thiết bị theo dõi.
>
> Bây giờ bơm đã về DỪNG và đang nghỉ 10 giây. Nếu cảm biến báo lỗi trong lúc chạy, hệ thống sẽ cắt bơm sớm và báo LỖI. Điểm quan trọng là bơm có thể tự dừng ngay cả khi web không gửi được lệnh tiếp theo. Đây là kết quả mô phỏng. Để xác nhận lượng nước tưới, nhóm em cần đo trên bơm thật.
