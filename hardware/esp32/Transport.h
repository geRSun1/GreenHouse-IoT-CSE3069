#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>
#include <esp_system.h>

// Bản USB mặc định. Để chạy MQTTS trực tiếp, tạo cả hai tệp cấu hình cục bộ.
#if __has_include("wifi.local.h") && __has_include("network.local.h")
#define USE_WIFI_MQTT 1
#include "wifi.local.h"
#include "network.local.h"
#include <WiFi.h>
#include <mqtt_client.h>
#include <time.h>
#include <atomic>
#else
#define USE_WIFI_MQTT 0
#endif

constexpr char DEVICE[] = "esp32-01";
constexpr char PREFIX[] = "vju/nhakinh/esp32-01/";
uint32_t bootId, lastHostAt;
bool receivedHost = false;

#if USE_WIFI_MQTT
struct Frame { char data[512]; uint32_t at; };
QueueHandle_t inbox;
esp_mqtt_client_handle_t broker;
std::atomic<bool> mqttReady{false};
std::atomic<bool> lostLink{false};
void mqttEvent(void *, esp_event_base_t, int32_t eventId, void *payload) {
  auto e = static_cast<esp_mqtt_event_handle_t>(payload);
  if (eventId == MQTT_EVENT_CONNECTED) {
    esp_mqtt_client_subscribe(broker, "vju/nhakinh/esp32-01/cmd", 1);
  } else if (eventId == MQTT_EVENT_SUBSCRIBED) {
    esp_mqtt_client_publish(broker, "vju/nhakinh/esp32-01/status", "online", 0, 1, 1);
    mqttReady = true;
  } else if (eventId == MQTT_EVENT_DISCONNECTED) {
    mqttReady = false;
    lostLink = true;
    xQueueReset(inbox);
  } else if (eventId == MQTT_EVENT_DATA && !e->retain && e->data_len > 0 &&
             e->data_len < 512 && e->data_len == e->total_data_len && e->current_data_offset == 0) {
    Frame cmd{};
    memcpy(cmd.data, e->data, e->data_len);
    cmd.at = millis();
    if (xQueueSend(inbox, &cmd, 0) != pdTRUE) lostLink = true;
  }
}
#endif

void beginTransport() {
  bootId = esp_random();
#if USE_WIFI_MQTT
  inbox = xQueueCreate(6, sizeof(Frame));
  if (!inbox) return;
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  configTime(0, 0, "pool.ntp.org", "time.google.com");
#endif
}

bool linkUp() {
#if USE_WIFI_MQTT
  return mqttReady && WiFi.status() == WL_CONNECTED;
#else
  return receivedHost && millis() - lastHostAt < 5000;
#endif
}

void tickNetwork() {
#if USE_WIFI_MQTT
  if (!inbox || broker || WiFi.status() != WL_CONNECTED || time(nullptr) < 1700000000) return;
  esp_mqtt_client_config_t cfg{};
  cfg.broker.address.uri = MQTT_URI;
  cfg.broker.verification.certificate = MQTT_CA_PEM;
  cfg.broker.verification.common_name = "greenhouse.local";
  cfg.credentials.client_id = "farmhouse-esp32-01";
  cfg.credentials.username = DEVICE;
  cfg.credentials.authentication.password = MQTT_PASSWORD;
  cfg.session.keepalive = 6;
  cfg.session.last_will.topic = "vju/nhakinh/esp32-01/status";
  cfg.session.last_will.msg = "offline";
  cfg.session.last_will.qos = 1;
  cfg.session.last_will.retain = 1;
  cfg.network.timeout_ms = 2000;
  cfg.network.reconnect_timeout_ms = 3000;
  broker = esp_mqtt_client_init(&cfg);
  if (!broker) return;
  esp_mqtt_client_register_event(broker, (esp_mqtt_event_id_t)ESP_EVENT_ANY_ID, mqttEvent, nullptr);
  esp_mqtt_client_start(broker);
#endif
}

bool publishFrame(const char *kind, JsonDocument &doc) {
#if USE_WIFI_MQTT
  if (!linkUp()) return false;
  String out;
  serializeJson(doc, out);
  const String topic = String(PREFIX) + kind;
  return esp_mqtt_client_enqueue(broker, topic.c_str(), out.c_str(), out.length(),
    strcmp(kind, "ack") == 0 ? 1 : 0, 0, true) >= 0;
#else
  doc["type"] = kind;
  String line;
  serializeJson(doc, line);
  Serial.println(line);
  return true;
#endif
}
