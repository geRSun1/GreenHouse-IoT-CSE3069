#pragma once
#include <stdint.h>

// Một nơi duy nhất quyết định cả hai đầu ra. Không phụ thuộc Wi-Fi, MQTT hay web.
struct MotorControl {
  enum Phase { STOP, RUN, FAULT };
  static constexpr uint32_t PUMP_MAX_RUN_MS = 20000;
  Phase phase = STOP;
  bool locked = true, fan = false, automatic = false;
  uint32_t started = 0, stopped = 0, fanSince = 0, leaseMs = 0;
  unsigned limit = 20, duty = 100, rest = 10;
  bool cooling = false;
  const char *message = "Khởi động, đã khóa hai tải";
  const char *state() const { return phase == RUN ? "CHAY" : phase == FAULT ? "LOI" : "DUNG"; }
  unsigned remainingRest(uint32_t now) const {
    const uint32_t elapsed = now - stopped;
    return cooling && elapsed < rest * 1000U ? (rest * 1000U - elapsed + 999) / 1000 : 0;
  }
  void stopFan() { fan = automatic = false; }
  void stop(uint32_t now, const char *why, bool fault = false) {
    if (phase == RUN) { stopped = now; cooling = true; }
    phase = fault ? FAULT : STOP;
    message = why;
  }
  void lock(uint32_t now) {
    locked = true;
    stopFan();
    stop(now, "Đã khóa hai tải");
  }
  void update(uint32_t now, bool valid, bool linked) {
    if (!linked && !locked) lock(now);
    if (cooling && !remainingRest(now)) cooling = false;
    if (locked || !valid) {
      stopFan();
      if (phase == RUN) stop(now, "Cảm biến không hợp lệ, đã ngắt tải", true);
      return;
    }
    if (phase == RUN && (now - started >= PUMP_MAX_RUN_MS || now - started >= limit * 1000U))
      stop(now, "Hết thời gian chạy, đã dừng bơm");
    if (automatic && now - fanSince >= leaseMs) stopFan();
  }
  const char *start(uint32_t now, bool valid) {
    if (locked) return "Đang khóa an toàn";
    if (!valid) return "Dữ liệu cảm biến không hợp lệ";
    if (phase != STOP) return "Bơm đang chạy hoặc cần xác nhận lỗi";
    if (remainingRest(now)) return "Bơm đang nghỉ";
    phase = RUN;
    started = now;
    message = "Đã bật đầu ra bơm";
    return nullptr;
  }
};
