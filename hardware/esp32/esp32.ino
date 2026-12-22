#include <ArduinoJson.h>
#include <DHT.h>
#include <Wire.h>
#include <esp_timer.h>
#include <driver/gpio.h>
#include "MotorControl.h"
#include "Transport.h"

// Định nghĩa chân GPIO theo sơ đồ phần cứng ESP32
constexpr int DHT_PIN = 14;
constexpr int LED_RED_PIN = 26;
constexpr int LED_GREEN_PIN = 27;
// Farm House rev1.0.1, trang 4, U1 J3_10/J3_11 -> U9/J9, J3_2/J3_3 -> U3/J10.
constexpr int PUMP_IN1_PIN = 5;
constexpr int PUMP_IN2_PIN = 17;
constexpr int FAN_IN1_PIN = 23;
constexpr int FAN_IN2_PIN = 22;
constexpr int LED_STRIP_1_PIN = 13;
constexpr int LED_STRIP_2_PIN = 12;
constexpr int BUZZER_PIN = 21;
constexpr int RS485_RX_PIN = 4;
constexpr int RS485_TX_PIN = 2;
constexpr int RS485_DIRECTION_PIN = 16; // LOW: Nhận, HIGH: Truyền

constexpr unsigned long TELEMETRY_INTERVAL_MS = 1000;
constexpr unsigned long SENSOR_INTERVAL_MS = 2000;
constexpr unsigned long SENSOR_STALE_MS = 6000;

struct Note;
DHT dht(DHT_PIN, DHT11);
enum class SensorSource { SEARCH, UNO, LOCAL };
SensorSource sensorSource = SensorSource::SEARCH;
bool i2cReady = false;
int sensorCode = 2;
// Ưu tiên Uno D8 như firmware gốc. Chốt nguồn khi có mẫu tốt đầu tiên.
// Không đổi nguồn để che lỗi cảm biến giữa một lần vận hành.
bool readClimate(float &t, float &h) {
  if (sensorSource != SensorSource::LOCAL && i2cReady) {
    sensorCode = 1;
    if (Wire.requestFrom(uint8_t(0x08), size_t(4)) == 4) {
      uint8_t b[4];
      for (auto &v : b) v = Wire.read();
      const int16_t rawT = (b[0] << 8) | b[1];
      const int16_t rawH = (b[2] << 8) | b[3];
      sensorCode = (rawT == 0x7fff || rawH == 0x7fff) ? 2 : 3;
      if (rawT >= 0 && rawT <= 500 && rawH >= 0 && rawH <= 1000) {
        sensorSource = SensorSource::UNO;
        t = rawT / 10.0f;
        h = rawH / 10.0f;
        sensorCode = 0;
        return true;
      }
    }
    if (sensorSource == SensorSource::UNO) return false;
  }
  t = dht.readTemperature();
  h = dht.readHumidity();
  if (isfinite(t) && isfinite(h) && t >= 0 && t <= 50 && h >= 0 && h <= 100) {
    sensorSource = SensorSource::LOCAL;
    sensorCode = 0;
    return true;
  }
  if (sensorSource == SensorSource::LOCAL) sensorCode = 2;
  return false;
}
HardwareSerial rs485(1);

// Biến trạng thái ESP32
float temperature = NAN;
float humidity = NAN;
bool autoMode = false;
float autoThreshold = 30.0f;
unsigned long lastValidSensorAt = 0;
bool ledRedOn = false;
bool ledGreenOn = false;
bool ledStripOn = false;
bool ledBlinking = false;
bool songPlaying = false;
const char *currentSong = nullptr;

// Biến trạng thái từ Arduino qua RS485
float arduinoTemperature = NAN;
float arduinoHumidity = NAN;
int rainRaw = -1;
bool heaterOn = false;
int servoAngle = 0;
int ledArray1 = 0;
int ledArray2 = 0;

unsigned long lastSensorRead = 0;
unsigned long lastTelemetry = 0;
unsigned long lastArduinoMessage = 0;
unsigned long lastBlink = 0;
unsigned long nextNoteAt = 0;
int blinkCount = 0;
int noteIndex = 0;
int currentSongIndex = -1;
String usbLine;
String rs485Line;

struct Note {
  int frequency;
  int duration;
};

const Note happyBirthday[] = {
  {262, 300}, {262, 300}, {294, 600}, {262, 600}, {349, 600}, {330, 1000},
  {262, 300}, {262, 300}, {294, 600}, {262, 600}, {392, 600}, {349, 1000}
};
const Note twinkleTwinkle[] = {
  {262, 500}, {262, 500}, {392, 500}, {392, 500}, {440, 500}, {440, 500},
  {392, 900}, {349, 500}, {349, 500}, {330, 500}, {330, 500}, {294, 500}
};
const Note jingleBells[] = {
  {330, 350}, {330, 350}, {330, 700}, {330, 350}, {330, 350}, {330, 700},
  {330, 350}, {392, 350}, {262, 500}, {294, 200}, {330, 900}
};

const Note *songNotes() {
  if (currentSongIndex == 0) return happyBirthday;
  if (currentSongIndex == 1) return twinkleTwinkle;
  if (currentSongIndex == 2) return jingleBells;
  return nullptr;
}

int songLength() {
  if (currentSongIndex == 0) return sizeof(happyBirthday) / sizeof(happyBirthday[0]);
  if (currentSongIndex == 1) return sizeof(twinkleTwinkle) / sizeof(twinkleTwinkle[0]);
  if (currentSongIndex == 2) return sizeof(jingleBells) / sizeof(jingleBells[0]);
  return 0;
}

void setLeds(bool red, bool green, bool strip) {
  ledRedOn = red;
  ledGreenOn = green;
  ledStripOn = strip;
  digitalWrite(LED_RED_PIN, red ? HIGH : LOW);
  digitalWrite(LED_GREEN_PIN, green ? HIGH : LOW);
  digitalWrite(LED_STRIP_1_PIN, strip ? HIGH : LOW);
  digitalWrite(LED_STRIP_2_PIN, strip ? HIGH : LOW);
}

// Cập nhật đầu ra tại vòng lặp, có thêm timer một lần ngắt GPIO5 khi hết hạn.
MotorControl motors;
esp_timer_handle_t cutOff = nullptr;
bool pumpDriven = false;
uint32_t seqNo = 0;
String seenIds[16];
unsigned seenIndex = 0;
bool stripFlash = false;
bool sensorInputValid(unsigned long now) {
  return isfinite(temperature) && isfinite(humidity) &&
         temperature >= -40 && temperature <= 80 && humidity >= 0 && humidity <= 100 &&
         lastValidSensorAt && now - lastValidSensorAt <= SENSOR_STALE_MS;
}

void cutPump(void *) {
  gpio_set_level((gpio_num_t)PUMP_IN1_PIN, 0);
}

void updateState(unsigned long now) {
#if USE_WIFI_MQTT
  if (lostLink.exchange(false)) motors.lock(now);
#endif
  const auto before = motors.phase;
  const bool oldFan = motors.fan;
  motors.update(now, sensorInputValid(now), linkUp());
  bool run = motors.phase == MotorControl::RUN;
  if (run && !pumpDriven) {
    uint32_t elapsed = now - motors.started;
    uint32_t limitMs = std::min<uint32_t>(motors.limit * 1000U, MotorControl::PUMP_MAX_RUN_MS);
    if (!cutOff || elapsed >= limitMs || esp_timer_start_once(cutOff, (limitMs - elapsed) * 1000ULL) != ESP_OK) {
      motors.stop(now, "Không thể đặt hẹn giờ an toàn", true);
      run = false;
    } else digitalWrite(PUMP_IN1_PIN, HIGH);
  }
  if (!run) {
    digitalWrite(PUMP_IN1_PIN, LOW);
    if (pumpDriven && cutOff) esp_timer_stop(cutOff);
  }
  pumpDriven = run;
  digitalWrite(FAN_IN1_PIN, motors.fan ? HIGH : LOW);
  if (before != motors.phase || oldFan != motors.fan) lastTelemetry = now - TELEMETRY_INTERVAL_MS;
}

void stopSong() {
  noTone(BUZZER_PIN);
  songPlaying = false;
  currentSong = nullptr;
  currentSongIndex = -1;
}

void startSong(const char *song, int index) {
  currentSong = song;
  currentSongIndex = index;
  noteIndex = 0;
  songPlaying = true;
  nextNoteAt = 0;
}

// Chuyển tiếp lệnh điều khiển từ ESP32 sang Arduino qua bus RS485
void sendToArduino(const String &cmd) {
  digitalWrite(RS485_DIRECTION_PIN, HIGH); // Bật chế độ truyền RS485
  delayMicroseconds(200);
  rs485.println(cmd);
  rs485.flush();
  delayMicroseconds(200);
  digitalWrite(RS485_DIRECTION_PIN, LOW);  // Quay lại chế độ nhận RS485
}

void sendTelemetry(unsigned long now);

const char *applyDashboard(JsonDocument &cmd, uint32_t now) {
  bool valid = sensorInputValid(now);
  const char *action = cmd["cmd"] | "";
  if ((cmd["lock"].is<int>() && cmd["lock"].as<int>() == 1)) {
    motors.lock(now);
    return nullptr;
  }
  if (!strcmp(action, "stop") || cmd["pump"] == 0) {
    motors.stop(now, "Đã dừng theo lệnh");
    return nullptr;
  }
  if (cmd["fan"] == 0) { motors.stopFan(); return nullptr; }
  if (!linkUp() || !cmd["boot"].is<uint32_t>() || cmd["boot"].as<uint32_t>() != bootId ||
      !cmd["seq"].is<uint32_t>() || seqNo - cmd["seq"].as<uint32_t>() > 4 ||
      !cmd["up_ms"].is<uint32_t>() || now - cmd["up_ms"].as<uint32_t>() > 4500)
    return "Lệnh cũ hoặc khác phiên khởi động";
  if (cmd["lock"] == 0) {
    if (!valid) return "Kiểm tra DHT11 trước khi mở khóa";
    motors.locked = false;
    motors.message = "Đã mở khóa, chờ lệnh";
    return nullptr;
  }
  if (!strcmp(action, "start") || cmd["pump"] == 1) return motors.start(now, valid);
  if (cmd["fan"] == 1) {
    if (!valid || motors.locked || motors.phase == MotorControl::FAULT) return "Đã khóa hoặc cảm biến lỗi";
    motors.fan = true;
    motors.automatic = !strcmp(cmd["src"] | "", "auto");
    motors.fanSince = now;
    motors.leaseMs = 90000;
    return nullptr;
  }
  if (!cmd["lim"].isNull() || !cmd["cd"].isNull() || !cmd["duty"].isNull()) {
    if (motors.phase != MotorControl::STOP || motors.cooling) return "Chờ bơm dừng và hết thời gian nghỉ";
    if ((!cmd["lim"].isNull() && (!cmd["lim"].is<int>() || cmd["lim"] < 3 || cmd["lim"] > 20)) ||
        (!cmd["cd"].isNull() && (!cmd["cd"].is<int>() || cmd["cd"] < 0 || cmd["cd"] > 600)) ||
        (!cmd["duty"].isNull() && cmd["duty"] != 100)) return "Bơm thật chỉ bật/tắt, thời gian 3–20 giây";
    motors.limit = cmd["lim"] | motors.limit;
    motors.rest = cmd["cd"] | motors.rest;
    return nullptr;
  }
  if (cmd["auto"].is<int>()) autoMode = cmd["auto"] == 1;
  else if (cmd["th"].is<float>() && cmd["th"] >= 0 && cmd["th"] <= 50) autoThreshold = cmd["th"].as<float>();
  else if (cmd["ledR"].is<int>() && !autoMode) setLeds(cmd["ledR"] == 1, ledGreenOn, ledStripOn);
  else if (cmd["ledG"].is<int>() && !autoMode) setLeds(ledRedOn, cmd["ledG"] == 1, ledStripOn);
  else if (cmd["ledArray"].is<int>()) {
    stripFlash = cmd["ledArray"] == 2;
    setLeds(ledRedOn, ledGreenOn, cmd["ledArray"] != 0);
  } else if (cmd["play"].is<int>() && cmd["play"] >= 0 && cmd["play"] <= 3) {
    const int index = cmd["play"];
    if (index == 3) { stopSong(); tone(BUZZER_PIN, 880, 250); }
    else startSong("dashboard", index);
  } else if (cmd["stop"] == 1) stopSong();
  else return "Lệnh không hỗ trợ hoặc đang ở chế độ tự động";
  return nullptr;
}

void handleDashboard(JsonDocument &cmd) {
  const char *id = cmd["cmd_id"] | "";
  if (!*id || strlen(id) > 64) return;
  bool duplicate = false;
  for (const auto &old : seenIds) if (old == id) duplicate = true;
  updateState(millis());
  const char *reason = nullptr;
  if (!duplicate) {
    seenIds[seenIndex++ % 16] = id;
    reason = applyDashboard(cmd, millis());
    updateState(millis());
    if (!reason && (!strcmp(cmd["cmd"] | "", "start") || cmd["pump"] == 1) && !pumpDriven)
      reason = "Bơm không được bật";
  }
  JsonDocument ack;
  ack["cmd_id"] = id;
  ack["status"] = duplicate ? "duplicate" : reason ? "rejected" : "applied";
  ack["reason"] = reason ? reason : "";
  ack["boot"] = bootId;
  ack["state"]["pump"] = motors.state();
  ack["state"]["fan"] = motors.fan;
  ack["state"]["lock"] = motors.locked;
  publishFrame("ack", ack);
  sendTelemetry(millis());
}

void handleUsbCommand(const String &line) {
  JsonDocument command;
  if (deserializeJson(command, line)) return;
  const char *type = command["type"] | "";
  if (!strcmp(type, "heartbeat")) {
    lastHostAt = millis();
    receivedHost = true;
    return;
  }
  if (command["cmd_id"].is<const char *>()) { handleDashboard(command); return; }
  if (strcmp(type, "query") == 0 || strcmp(type, "ping") == 0) {
    sendTelemetry(millis());
  } else if (strcmp(type, "setPump") == 0) {
    // Lệnh USB cũ không được tự mở khóa.
    if (command["enabled"] == false) motors.stop(millis(), "Dừng qua USB");
    else if (command["enabled"] == true && receivedHost) motors.start(millis(), sensorInputValid(millis()));
    updateState(millis());
    sendTelemetry(millis());
  } else if (strcmp(type, "setAutoMode") == 0) {
    autoMode = command["enabled"] | false;
    sendTelemetry(millis());
  } else if (strcmp(type, "setThreshold") == 0) {
    const float value = command["value"] | -1.0f;
    if (value >= 0.0f && value <= 60.0f) {
      autoThreshold = value;
    }
    sendTelemetry(millis());
  } else if (strcmp(type, "setLed") == 0) {
    const bool enabled = command["enabled"] | false;
    const char *name = command["name"] | "";
    ledBlinking = false;
    if (strcmp(name, "ledRed") == 0) {
      ledRedOn = enabled;
      digitalWrite(LED_RED_PIN, enabled ? HIGH : LOW);
    } else if (strcmp(name, "ledGreen") == 0) {
      ledGreenOn = enabled;
      digitalWrite(LED_GREEN_PIN, enabled ? HIGH : LOW);
    } else if (strcmp(name, "ledStrip") == 0) {
      ledStripOn = enabled;
      digitalWrite(LED_STRIP_1_PIN, enabled ? HIGH : LOW);
      digitalWrite(LED_STRIP_2_PIN, enabled ? HIGH : LOW);
    }
    sendTelemetry(millis());
  } else if (strcmp(type, "ledPreset") == 0) {
    const char *preset = command["preset"] | "";
    if (strcmp(preset, "allOn") == 0) {
      ledBlinking = false;
      setLeds(true, true, true);
    } else if (strcmp(preset, "allOff") == 0) {
      ledBlinking = false;
      setLeds(false, false, false);
    } else if (strcmp(preset, "blink") == 0) {
      ledBlinking = true;
      blinkCount = 0;
      lastBlink = 0;
    }
    sendTelemetry(millis());
  } else if (strcmp(type, "playSong") == 0) {
    const char *song = command["song"] | "";
    if (strcmp(song, "happy-birthday") == 0) startSong("happy-birthday", 0);
    else if (strcmp(song, "twinkle-twinkle") == 0) startSong("twinkle-twinkle", 1);
    else if (strcmp(song, "jingle-bells") == 0) startSong("jingle-bells", 2);
    sendTelemetry(millis());
  } else if (strcmp(type, "stopSong") == 0) {
    stopSong();
    sendTelemetry(millis());
  }
  // Chuyển tiếp các lệnh điều khiển phần cứng của Arduino qua RS485
  else if (strcmp(type, "setHeater") == 0 ||
           strcmp(type, "setServo") == 0 ||
           strcmp(type, "setArrayLed") == 0) {
    sendToArduino(line);
  }
}

void readUsbCommands() {
  for (int budget = 128; budget && Serial.available(); --budget) {
    const char value = static_cast<char>(Serial.read());
    if (value == '\n') {
      handleUsbCommand(usbLine);
      usbLine = "";
    } else if (value != '\r' && usbLine.length() < 512) {
      usbLine += value;
    }
  }
}

// Đọc dữ liệu từ Arduino gửi về qua RS485
void readArduinoMessages() {
  for (int budget = 128; budget && rs485.available(); --budget) {
    const char value = static_cast<char>(rs485.read());
    if (value == '\n') {
      JsonDocument message;
      if (!deserializeJson(message, rs485Line) &&
          strcmp(message["type"] | "", "arduinoTelemetry") == 0) {
        if (!message["temp"].isNull()) {
          arduinoTemperature = message["temp"].as<float>();
        }
        if (!message["humidity"].isNull()) {
          arduinoHumidity = message["humidity"].as<float>();
        }
        rainRaw = message["rainRaw"] | -1;
        heaterOn = message["heater"] | false;
        if (!message["servoAngle"].isNull()) {
          servoAngle = message["servoAngle"].as<int>();
        }
        ledArray1 = message["ledArray1"] | 0;
        ledArray2 = message["ledArray2"] | 0;

        lastArduinoMessage = millis();
      }
      rs485Line = "";
    } else if (value != '\r' && rs485Line.length() < 380) {
      rs485Line += value;
    }
  }
}

void updateBuzzer(unsigned long now) {
  if (!songPlaying) return;
  if (now < nextNoteAt) return;

  if (noteIndex >= songLength()) {
    stopSong();
    return;
  }

  const Note note = songNotes()[noteIndex++];
  if (note.frequency > 0) tone(BUZZER_PIN, note.frequency, note.duration);
  nextNoteAt = now + static_cast<unsigned long>(note.duration + 70);
}

void updateBlink(unsigned long now) {
  if (!ledBlinking || now - lastBlink < 350) return;
  lastBlink = now;
  const bool enabled = blinkCount % 2 == 0;
  setLeds(enabled, enabled, enabled);
  blinkCount++;
  if (blinkCount >= 10) {
    ledBlinking = false;
    setLeds(false, false, false);
  }
}

// Gói chung cho dashboard MQTT, giữ các trường USB cũ khi dùng cáp.
void sendTelemetry(unsigned long now) {
  JsonDocument m;
  bool valid = sensorInputValid(now);
  m["dev"] = DEVICE;
  m["boot"] = bootId;
  m["seq"] = ++seqNo;
  m["up_ms"] = now;
  m["valid"] = valid;
  m["code"] = valid ? 0 : (sensorCode ? sensorCode : 4);
  m["sensor"] = sensorSource == SensorSource::UNO ? "Uno D8 · I2C" :
                sensorSource == SensorSource::LOCAL ? "ESP32 GPIO14" : "Chờ Uno hoặc GPIO14";
  if (valid) { m["t"] = temperature; m["h"] = humidity; }
  else { m["t"] = nullptr; m["h"] = nullptr; }
  m["ledR"] = int(ledRedOn);
  m["ledG"] = int(ledGreenOn);
  m["ledArray"] = stripFlash ? 2 : int(ledStripOn);
  m["auto"] = int(autoMode);
  m["th"] = autoThreshold;
  m["song"] = currentSongIndex;
  m["lock"] = int(motors.locked);
  m["fan"]["on"] = int(motors.fan);
  m["fan"]["by"] = motors.automatic ? "auto" : "manual";
  m["fan"]["lease"] = motors.automatic && now - motors.fanSince < motors.leaseMs ?
      (motors.leaseMs - (now - motors.fanSince)) / 1000 : 0;
  JsonObject p = m["pump"].to<JsonObject>();
  p["st"] = motors.state();
  p["out"] = pumpDriven ? 100 : 0;
  p["duty"] = 100;
  p["lim"] = motors.limit;
  p["cd"] = motors.rest;
  p["cool"] = motors.remainingRest(now);
  p["el"] = pumpDriven ? (now - motors.started) / 1000 : 0;
  p["msg"] = motors.message;
  m["period"] = 1;
#if USE_WIFI_MQTT
  m["src"] = "mqtt";
  m["rssi"] = WiFi.RSSI();
#else
  m["src"] = "usb";
  m["type"] = "telemetry";
  m["temp"] = m["t"];
  m["humidity"] = m["h"];
  m["pumpState"] = pumpDriven ? "RUN" : motors.phase == MotorControl::FAULT ? "ERROR" : "STOP";
  m["pumpFault"] = motors.phase == MotorControl::FAULT ? "invalid_sensor" : nullptr;
  m["ledRed"] = ledRedOn;
  m["ledGreen"] = ledGreenOn;
  m["ledStrip"] = ledStripOn;
  m["autoMode"] = autoMode;
  m["autoThreshold"] = autoThreshold;
  m["buzzerSong"] = songPlaying ? currentSong : nullptr;
#endif
  const bool connected = lastArduinoMessage && now - lastArduinoMessage < 6000;
  m["arduinoConnected"] = connected || (sensorSource == SensorSource::UNO && valid);
  if (sensorSource == SensorSource::UNO && valid) {
    m["arduinoTemp"] = temperature;
    m["arduinoHumidity"] = humidity;
  }
  if (connected) {
    m["arduinoTemp"] = arduinoTemperature;
    m["arduinoHumidity"] = arduinoHumidity;
    if (rainRaw >= 0) m["rainRaw"] = rainRaw;
    m["heater"] = heaterOn;
    m["servoAngle"] = servoAngle;
    m["ledArray1"] = ledArray1;
    m["ledArray2"] = ledArray2;
  }
  publishFrame("telemetry", m);
  lastTelemetry = now;
}

void setup() {
  for (int pin : {PUMP_IN1_PIN, PUMP_IN2_PIN, FAN_IN1_PIN, FAN_IN2_PIN}) {
    pinMode(pin, OUTPUT);
    digitalWrite(pin, LOW);
  }
  esp_timer_create_args_t args{};
  args.callback = cutPump;
  args.name = "pump-stop";
  if (esp_timer_create(&args, &cutOff) != ESP_OK) cutOff = nullptr;
  pinMode(LED_RED_PIN, OUTPUT);
  pinMode(LED_GREEN_PIN, OUTPUT);
  pinMode(LED_STRIP_1_PIN, OUTPUT);
  pinMode(LED_STRIP_2_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(RS485_DIRECTION_PIN, OUTPUT);
  digitalWrite(RS485_DIRECTION_PIN, LOW);
  setLeds(false, false, false);
  Serial.begin(115200);
  rs485.begin(115200, SERIAL_8N1, RS485_RX_PIN, RS485_TX_PIN);
  dht.begin();
  i2cReady = Wire.begin(33, 32, 100000);
  Wire.setTimeOut(35);
  beginTransport();
}

void loop() {
  updateState(millis());
  tickNetwork();
#if USE_WIFI_MQTT
  Frame frame;
  if (inbox && xQueueReceive(inbox, &frame, 0) && millis() - frame.at < 1500) {
    JsonDocument cmd;
    if (!deserializeJson(cmd, frame.data)) handleDashboard(cmd);
  }
#else
  readUsbCommands();
#endif
  readArduinoMessages();
  const unsigned long now = millis();

  // Đọc cảm biến nhiệt độ & độ ẩm định kỳ
  if (now - lastSensorRead >= SENSOR_INTERVAL_MS) {
    lastSensorRead = now;
    float newTemperature = NAN, newHumidity = NAN;
    if (readClimate(newTemperature, newHumidity)) {
      temperature = newTemperature;
      humidity = newHumidity;
      lastValidSensorAt = now;
    } else {
      temperature = NAN;
      humidity = NAN;
    }

    // Chế độ tự động cảnh báo nhiệt độ
    if (autoMode && !ledBlinking && isfinite(temperature)) {
      const bool isHot = temperature >= autoThreshold;
      setLeds(isHot, !isHot, ledStripOn);
    }
  }

  if (stripFlash && now - lastBlink >= 500) {
    lastBlink = now;
    setLeds(ledRedOn, ledGreenOn, !ledStripOn);
  }
  updateBlink(now);
  updateBuzzer(now);
  updateState(millis());

  // Gửi telemetry định kỳ lên máy tính
  if (millis() - lastTelemetry >= TELEMETRY_INTERVAL_MS) sendTelemetry(millis());
}
