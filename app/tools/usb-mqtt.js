// Một cầu nối cho ESP32 nạp bản USB. Không tự dò/mở thiết bị khác.
import mqtt from 'mqtt';
import { SerialPort, ReadlineParser } from 'serialport';
import fs from 'node:fs';

const path = process.env.ESP_PORT;
const T = process.env.MQTT_BASE + '/esp32-01';
const status = T + '/status';
const client = mqtt.connect(process.env.MQTT_URL, {
  ca: fs.readFileSync(process.env.MQTT_CA), rejectUnauthorized: true,
  clientId: 'farmhouse-usb', username: 'esp32-01', password: process.env.ESP_PASS,
  queueQoSZero: false, clean: true, keepalive: 6,
  will: { topic: status, payload: 'offline', qos: 1, retain: true },
});
const serial = new SerialPort({ path, baudRate: 115200, autoOpen: false });
const lines = serial.pipe(new ReadlineParser({ delimiter: '\n' }));
let lastSeen = 0, online = false, opening = false, identified = false;
function mark(up) {
  if (client.connected && up !== online) client.publish(status, up ? 'online' : 'offline', { retain: true, qos: 1 });
  online = up;
}
const reset = () => { lastSeen = 0; identified = false; mark(false); };
const write = data => serial.write(data + '\n', e => { if (e) reset(); });
serial.on('error', e => { console.warn('USB:', e.message); reset(); });
serial.on('close', reset);
client.on('error', e => console.warn('USB/MQTT:', e.message));
client.on('close', reset);
client.on('connect', () => {
  client.subscribe(T + '/cmd', { qos: 1 });
  client.publish(status, 'offline', { retain: true, qos: 1 });
});
client.on('message', (topic, raw, packet) => {
  if (topic !== T + '/cmd' || packet.retain || !online || !serial.isOpen || Date.now() - lastSeen > 3500 || raw.length > 510) return;
  const text = raw.toString();
  if (!/[\r\n]/.test(text)) write(text);
});
lines.on('data', line => {
  if (!client.connected || line.length > 2100) return;
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m?.type === 'telemetry' && m.src === 'usb' && m.dev === 'esp32-01' && m.pump?.st && m.fan?.on != null) {
    lastSeen = Date.now();
    identified = true;
    mark(true);
    client.publish(T + '/telemetry', JSON.stringify(m));
  } else if (identified && m?.type === 'ack' && m.cmd_id) client.publish(T + '/ack', JSON.stringify(m), { qos: 1 });
});
let retry = 0;
setInterval(() => {
  if (Date.now() - lastSeen > 3500) reset();
  if (serial.isOpen && identified && client.connected) write('{"type":"heartbeat"}');
  if (!serial.isOpen && !opening && Date.now() >= retry) {
    opening = true;
    serial.open(err => {
      opening = false;
      retry = Date.now() + 5000;
      if (err) console.warn(path, err.message);
      else console.log(path, '115200 · Chờ gói esp32-01 USB');
    });
  }
}, 1000);
