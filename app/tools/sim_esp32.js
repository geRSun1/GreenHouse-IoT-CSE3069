// Giả lập 1 ESP32 nhà kính (sim-01) để thử broker + app khi chưa cắm board. Đây là THIẾT BỊ MÔ PHỎNG:
// mọi số đo là số tạo ngẫu nhiên, "đã áp dụng" chỉ là trạng thái trong chương trình, không chứng minh tải thật chạy.
// Cùng topic/định dạng với firmware: status (LWT), telemetry có seq, event, nhận cmd, gửi ack (Bài 6),
// khóa an toàn + lease cho lệnh tự động (Bài 7), TLS (Bài 8), bộ đệm 30 bản ghi + gửi bù + giả lập mất mạng (Bài 9).
import mqtt from 'mqtt';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.MQTT_BASE || 'vju/nhakinh';
const NAME = process.env.SIM_DEVICE || 'sim-01';
const T = `${BASE}/${NAME}`;
const URL_ = process.env.MQTT_URL || 'mqtts://localhost:8883';
const CA = process.env.MQTT_CA || path.join(DIR, '..', '..', 'mqtt', 'tls', 'ca.crt');
const ST = ['DUNG', 'CHAY', 'LOI'];
const BUF_N = 30, DEDUP_N = 16, FAN_LEASE_S = 90;

const s = { song: -1, t: 27, h: 60, ledR: 0, ledG: 0, ledArray: 0, auto: 0, th: 30, pst: 0, duty: 50, lim: 20, cd: 10,
            since: 0, coolUntil: 0, msg: 'Khoi dong: tai tat (DUNG)', rx: 0, boot: Math.floor(Date.now() / 1000) % 65536,
            lock: 0, fan: 0, fanAuto: false, leaseUntil: 0, testT: null, fault: 0, period: 2, seq: 0 };
let t0 = Date.now();
const ring = []; let dropped = 0, replayed = 0;
const seen = new Map();           // cmd_id -> trạng thái lần đầu (giữ DEDUP_N mục gần nhất)
let outageUntil = 0, powered = true, scenario = null, pumpTimer;
function stopPump(why, fault = false) {
  clearTimeout(pumpTimer);
  if (s.pst === 1) s.coolUntil = Date.now() + s.cd * 1000;
  setState(fault ? 2 : 0, why);
}
function safety() {
  if (s.pst === 1 && (code() || s.lock)) stopPump('Cảm biến lỗi hoặc khóa an toàn', !!code());
  if (s.pst === 1 && Date.now() - s.since >= s.lim * 1000) stopPump('Đã đủ ' + s.lim + ' giây');
  fanSafety();
}

const client = mqtt.connect(URL_, {
  username: process.env.SIM_USER, password: process.env.SIM_PASS, clientId: `nhakinh-${NAME}`, keepalive: 15,
  will: { topic: `${T}/status`, payload: 'offline', qos: 1, retain: true },
  queueQoSZero: false,            // không để thư viện tự đệm: bộ đệm hữu hạn do chương trình quản lý (Bài 9)
  ...(URL_.startsWith('mqtts:') ? { ca: fs.readFileSync(CA), rejectUnauthorized: true } : {}),
});
const up = () => client.connected && Date.now() >= outageUntil;

function event(lv, msg) {
  console.log(`[${lv}] ${msg}`);
  if (up()) client.publish(`${T}/event`, JSON.stringify({ lv, boot: s.boot, ms: Date.now() - t0, msg }));
}
function setState(p, why) {
  s.msg = `${ST[s.pst]} -> ${ST[p]}: ${why}`;
  event(p === 2 ? 'E' : 'I', `B3 FSM ${s.msg}`);
  s.pst = p; s.since = Date.now();
}
const code = () => (s.fault ? 2 : 0);
const temp = () => (s.fault ? null : s.testT ?? s.t);

function fanSafety() {
  if (!s.fan) return;
  const why = s.lock ? 'khoa an toan' : code() ? 'loi cam bien' : s.pst === 2 ? 'may bom dang LOI'
    : s.fanAuto && Date.now() >= s.leaseUntil ? 'het han lenh tu dong (mat lien lac voi dich vu?)' : null;
  if (!why) return;
  s.fan = 0; s.fanAuto = false;
  event('W', `B7 Tắt quạt: ${why}`);
}

function telemetry() {
  if (!powered) return;
  const now = Date.now();
  s.t = Math.round((s.t + (Math.random() - 0.5) * 0.4 + (s.pst === 1 ? -0.1 : 0.02)) * 10) / 10;
  s.h = Math.round(Math.min(95, Math.max(30, s.h + (Math.random() - 0.5) * 2 + (s.pst === 1 ? 0.6 : -0.1))));
  const t = temp();
  if (s.auto && t != null) { s.ledR = t >= s.th ? 1 : t <= s.th - 1 ? 0 : s.ledR; s.ledG = s.ledR ? 0 : 1; }
  safety();
  const seq = ++s.seq;
  const rec = { dev: NAME, boot: s.boot, seq, up_ms: now - t0, ts: now, valid: !code(), t, h: s.fault ? null : s.h, code: code() };
  const sample = {
    ...rec, src: s.testT != null ? 'test' : 'sim', ledR: s.ledR, ledG: s.ledG, ledArray: s.ledArray, auto: s.auto, th: s.th, song: s.song,
    pump: { st: ST[s.pst], duty: s.duty, out: s.pst === 1 ? s.duty : 0, lim: s.lim, cd: s.cd,
            el: s.pst === 1 ? Math.floor((now - s.since) / 1000) : 0,
            cool: Math.max(0, Math.ceil((s.coolUntil - now) / 1000)), msg: s.msg },
    lock: s.lock, fan: { on: s.fan, by: s.fanAuto ? 'auto' : 'manual', lease: s.fanAuto && s.fan ? Math.max(0, Math.round((s.leaseUntil - now) / 1000)) : 0 },
    buf: { n: ring.length, max: BUF_N, drop: dropped, replay: replayed }, period: s.period,
    rssi: scenario?.kind === 'jitter' ? -78 - Math.floor(Math.random() * 12) : -55 - Math.floor(Math.random() * 10), up: Math.floor((now - t0) / 1000), rx: s.rx,
  };
  if (!up()) {
    if (ring.length === BUF_N) { ring.shift(); dropped++; }
    ring.push(sample);
    return;
  }
  client.publish(T + '/telemetry', JSON.stringify(sample));
}
function flush() {
  while (ring.length && up()) {
    client.publish(`${T}/telemetry`, JSON.stringify({ ...ring.shift(), replay: 1 }));
    replayed++;
    if (!ring.length) event('I', `B9 Da gui bu xong, tong gui bu ${replayed}, bo ${dropped}`);
  }
}
let timer = setInterval(telemetry, s.period * 1000);

function apply(c, isAuto) {
  let rej = '';
  const R = (why) => { rej ||= why; };
  if (isAuto && s.lock) return 'dang khoa an toan';
  if (isAuto && code()) return 'loi cam bien';
  if (isAuto && s.pst === 2) return 'may bom dang LOI';
  if (c.cmd === 'stop' || c.pump === 0) { stopPump('Dừng theo lệnh'); return ''; }
  if (c.lock === 1) { s.lock = 1; stopPump('Khóa an toàn'); fanSafety(); return ''; }
  if ('fan' in c) {
    if (![0,1].includes(c.fan)) return 'Lệnh quạt không hợp lệ';
    if (c.fan && (s.lock || code() || s.pst === 2)) return 'Đang khóa hoặc có lỗi';
    s.fan = c.fan;
    s.fanAuto = isAuto && !!s.fan;
    s.leaseUntil = Date.now() + FAN_LEASE_S * 1000;
    return '';
  }
  if (['duty','lim','cd'].some(k => k in c) && (s.pst || Date.now() < s.coolUntil)) return 'Chờ bơm dừng và hết thời gian nghỉ';
  if ('auto' in c) s.auto = +c.auto ? 1 : 0;
  if ('th' in c) s.th = +c.th;
  if (!s.auto) { if ('ledR' in c) s.ledR = +c.ledR ? 1 : 0; if ('ledG' in c) s.ledG = +c.ledG ? 1 : 0; }
  else if ('ledR' in c || 'ledG' in c) R('che do tu dong tai node dang quan ly LED R/G');
  if ('play' in c && +c.play >= 0 && +c.play <= 3) {
    s.song = +c.play; clearTimeout(s.songTimer);
    s.songTimer = setTimeout(() => { s.song = -1; telemetry(); }, s.song === 3 ? 1000 : 10000);
  }
  if ('stop' in c) { s.song = -1; clearTimeout(s.songTimer); }
  if ('ledArray' in c) s.ledArray = Math.max(0, Math.min(2, +c.ledArray | 0));
  for (const [k, lo, hi] of [['duty', 1, 100], ['lim', 3, 20], ['cd', 0, 600]])
    if (k in c) { if (Number.isInteger(c[k]) && c[k] >= lo && c[k] <= hi) s[k] = c[k]; else R(`${k} sai`); }
  if ('lock' in c) { s.lock = +c.lock ? 1 : 0; event(s.lock ? 'W' : 'I', `B7 ${s.lock ? 'Bat' : 'Mo'} khoa an toan`); if (s.lock && s.pst === 1) setState(0, 'khoa an toan'); fanSafety(); }
  if ('testT' in c) { s.testT = c.testT == null ? null : +c.testT; event('W', `B7 Du lieu thu: ${s.testT == null ? 'tat' : 't=' + s.testT + ' C'}`); }
  if ('testFault' in c) s.fault = +c.testFault ? 1 : 0;
  if ('period' in c) { if (Number.isInteger(c.period) && c.period >= 1 && c.period <= 60) { s.period = c.period; clearInterval(timer); timer = setInterval(telemetry, s.period * 1000); } else R('period phai 1-60 s'); }
  safety();
  if (rej) return rej;
  if (c.cmd === 'start' || c.pump === 1) {
    const left = Math.ceil((s.coolUntil - Date.now()) / 1000);
    const why = code() ? 'Cảm biến lỗi' : s.lock ? 'dang khoa an toan' : s.pst === 1 ? 'dang CHAY, khong gia han gio' : s.pst === 2 ? 'dang LOI' : left > 0 ? `dang nghi, con ${left}s` : '';
    if (why) { event('W', `B3 Giu ${ST[s.pst]}, tu choi: ${why}`); R(why); }
    else {
      setState(1, `Bơm ${s.duty}%, tối đa ${s.lim}s`);
      pumpTimer = setTimeout(() => {
        if (s.pst !== 1) return;
        stopPump('Đã đủ ' + s.lim + ' giây');
        telemetry();
      }, s.lim * 1000);
    }
  }
  if ('outage' in c || 'scenario' in c) {
    const kind = c.scenario || 'network', seconds = c.outage ?? 20;
    if (scenario || !['jitter','network','power'].includes(kind) || !Number.isInteger(seconds) || seconds < 5 || seconds > 120)
      return 'Kịch bản bận hoặc thời gian ngoài 5–120 giây';
    scenario = { kind, start: Date.now() + 400, end: Date.now() + 400 + seconds * 1000 };
    setTimeout(beginScenario, 400);
  }
  return rej;
}

// Chỉ cắt kết nối MQTT của trình giả lập. Broker và các thiết bị khác vẫn hoạt động.
function beginScenario() {
  const { kind, end } = scenario;
  const label = { jitter: 'Mạng chập chờn', network: 'Mất mạng', power: 'Mất điện' }[kind];
  client.publish(T + '/event', JSON.stringify({ lv: 'W', msg: label + ' · mô phỏng', incident: scenario }), { qos: 1 });
  if (kind === 'power') {
    powered = false;
    clearTimeout(pumpTimer);
    clearTimeout(s.songTimer);
    ring.length = 0;
    Object.assign(s, { pst: 0, fan: 0, fanAuto: false, ledR: 0, ledG: 0, ledArray: 0, auto: 0, song: -1, lock: 1,
      fault: 0, testT: null, since: 0, coolUntil: 0, msg: 'Có điện trở lại, đã khóa hai tải' });
  }
  function drop() {
    if (!scenario || Date.now() >= end) { scenario = null; return; }
    outageUntil = kind === 'jitter' ? Math.min(Date.now() + 4300, end) : end;
    client.options.reconnectPeriod = 0;
    if (client.connected) client.stream.destroy();
    setTimeout(() => {
      outageUntil = 0;
      if (kind === 'power') {
        powered = true; s.boot++; s.seq = 0; t0 = Date.now(); seen.clear();
      }
      const more = kind === 'jitter' && Date.now() + 3600 < end;
      if (!more) scenario = null;
      client.options.reconnectPeriod = 3000;
      if (!client.connected) client.reconnect();
      if (more) setTimeout(drop, 3500);
    }, Math.max(1, outageUntil - Date.now()));
  }
  setTimeout(drop, 120);
}

client.on('connect', () => {
  console.log(`Gia lap ${NAME}: da ket noi ${URL_}, topic ${T}/#`);
  client.publish(`${T}/status`, 'online', { qos: 1, retain: true });
  client.subscribe(`${T}/cmd`, { qos: 1 });
  event('I', `MQTT da ket noi (gia lap), topic ${T}, dem ${ring.length} ban ghi cho gui bu`);
  flush();
  telemetry();
});

client.on('message', (_topic, buf) => {
  if (!up() || !powered) return;
  s.rx++;
  let c;
  try { c = JSON.parse(buf); } catch { event('W', `B3 Giu ${ST[s.pst]}, tu choi: lenh sai '${buf}'`); return telemetry(); }
  if (!c || typeof c !== 'object' || Array.isArray(c)) return;
  console.log('<-', JSON.stringify(c));
  const id = typeof c.cmd_id === 'string' ? c.cmd_id.replace(/[^\w.-]/g, '').slice(0, 40) : '';
  const isAuto = c.src === 'auto';
  const ack = (status, reason = '') => id && client.publish(`${T}/ack`, JSON.stringify({ cmd_id: id, status, reason, boot: s.boot, up_ms: Date.now() - t0,
    state: { ledR: s.ledR, ledG: s.ledG, ledArray: s.ledArray, pump: ST[s.pst], lock: s.lock }, sim: 1 }));
  if (id && seen.has(id)) { event('W', `B6 Lenh trung ${id} (lan dau: ${seen.get(id)}), khong thuc hien lai`); return ack('duplicate', seen.get(id)); }
  if (process.env.SIM_DROP_ACK === '1') console.log('(SIM_DROP_ACK: bo qua ack de thu qua han)');
  const rej = apply(c, isAuto);
  if (id) { seen.set(id, rej ? 'rejected' : 'applied'); if (seen.size > DEDUP_N) seen.delete(seen.keys().next().value); }
  if (process.env.SIM_DROP_ACK !== '1') ack(rej ? 'rejected' : 'applied', rej);
  telemetry();
});

client.on('error', (e) => console.log('MQTT loi:', e.message));
