// Windows: node local.mjs để chạy, Ctrl+C hoặc node local.mjs stop để dừng.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const work = path.join(root, '.local-windows');
const marker = path.join(work, 'running');
const app = path.join(root, 'app');
const lab = path.join(root, 'lab_nhom', 'dashboard');
const hasLab = fs.existsSync(path.join(lab, 'server.js')) && fs.existsSync(path.join(lab, 'tools', 'sim_nhom.js'));
const brokerDir = 'mqtt';
const node = path.join(work, 'node_modules', 'node-win-x64', 'bin', 'node.exe');
const mosq = path.join(process.env.ProgramFiles, 'mosquitto');
const host = '127.0.0.1';
const children = new Set();

if (process.argv[2] === 'stop') {
  fs.rmSync(marker, { force: true });
  console.log('Đã gửi yêu cầu dừng dashboard.');
  process.exit(0);
}

const [mode = 'sim', target] = process.argv.slice(2);
const hardware = mode === 'usb' || mode === 'wifi';
const wifi = mode === 'wifi' || mode === 'prepare';
if (!['sim', 'usb', 'wifi', 'prepare'].includes(mode) ||
    (mode === 'usb' && !/^COM[1-9][0-9]*$/i.test(target)) ||
    (wifi && (!net.isIPv4(target || '') || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(target))))
  throw Error('Dùng node local.mjs [usb COM5 | prepare IP_LAN | wifi IP_LAN | stop]');
if (mode === 'wifi' && !Object.values(os.networkInterfaces()).flat().some(n => n.address === target))
  throw Error('IP LAN phải thuộc máy đang chạy Mosquitto.');
fs.mkdirSync(work, { recursive: true });
const espKey = path.join(work, 'esp-password.local');
const loadKey = () => fs.readFileSync(espKey, 'utf8').trim();
if (mode === 'prepare') {
  if (!fs.existsSync(espKey)) fs.writeFileSync(espKey, randomBytes(24).toString('hex'), { mode: 0o600 });
  const openssl = (...args) => execFileSync('openssl.exe', args, { cwd: work, windowsHide: true, stdio: 'inherit' });
  if (!fs.existsSync(path.join(work, 'lan-ca.crt'))) {
    fs.writeFileSync(path.join(work, 'ca.cnf'), '[req]\ndistinguished_name=dn\nprompt=no\nx509_extensions=ext\n[dn]\nCN=FarmHouse local CA\n[ext]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n');
    openssl('req','-x509','-newkey','rsa:2048','-nodes','-days','3650','-config','ca.cnf','-keyout','lan-ca.key','-out','lan-ca.crt','-quiet');
  }
  fs.writeFileSync(path.join(work,'leaf.cnf'), '[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=greenhouse.local\n[ext]\nsubjectAltName=DNS:greenhouse.local\nbasicConstraints=critical,CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n');
  openssl('req','-new','-newkey','rsa:2048','-nodes','-config','leaf.cnf','-keyout','lan.key','-out','lan.csr','-quiet');
  openssl('x509','-req','-in','lan.csr','-CA','lan-ca.crt','-CAkey','lan-ca.key','-CAcreateserial','-days','825','-extfile','leaf.cnf','-extensions','ext','-out','lan.crt');
  const fw = path.join(root, 'hardware', 'esp32');
  const ca = fs.readFileSync(path.join(work,'lan-ca.crt'),'utf8');
  fs.writeFileSync(path.join(fw,'network.local.h'), `#pragma once
#define MQTT_URI "mqtts://${target}:8884"
#define MQTT_PASSWORD "${loadKey()}"
static const char MQTT_CA_PEM[] = R"PEM(${ca})PEM";
`, { mode: 0o600 });
  console.log('Đã tạo network.local.h. Điền Wi-Fi trong wifi.local.h rồi biên dịch và nạp ESP32.');
  process.exit(0);
}
if (wifi && !fs.existsSync(espKey)) throw Error('Chạy node local.mjs prepare ' + target + ' trước.');
// Kiểm tra cổng trước khi thay thông tin xác thực của broker riêng.
for (const port of [3001, 8883, ...(hasLab ? [3100, 18884] : []), ...(wifi ? [8884] : [])]) {
  const s = net.createServer();
  await new Promise((resolve, reject) => {
    s.once('error', () => reject(new Error('Cổng ' + port + ' đang bận. Kiểm tra bản đang chạy.')));
    s.listen(port, port === 8884 ? target : host, () => s.close(resolve));
  });
}

fs.mkdirSync(work, { recursive: true });
function install(cwd, args, bin = '') {
  const env = { ...process.env };
  if (bin) env.PATH = bin + path.delimiter + process.env.PATH;
  execFileSync('cmd.exe', ['/d', '/c', 'npm.cmd', ...args, '--no-audit', '--no-fund'],
    { cwd, env, windowsHide: true, stdio: 'inherit' });
}
if (!fs.existsSync(node)) install(work, ['install', '--prefix', '.', '--no-save', '--no-package-lock', 'node-win-x64@22']);
if (!fs.existsSync(path.join(app, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node'))) {
  install(app, ['ci'], path.dirname(node));
}
if (!fs.existsSync(path.join(app, 'node_modules', 'serialport'))) install(app, ['ci'], path.dirname(node));
if (hasLab && !fs.existsSync(path.join(lab, 'node_modules', 'mqtt'))) install(lab, ['ci'], path.dirname(node));

const run = (exe, args, options = {}) => execFileSync(exe, args, {
  cwd: work, windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'], ...options,
});
const write = (file, text) => fs.writeFileSync(path.join(work, file), text, { mode: 0o600 });
const pass = () => randomBytes(24).toString('hex');
const appPass = pass(), simPass = pass();
const espPass = wifi ? loadKey() : pass();
write('passwd', 'app:' + appPass + '\nsim-01:' + simPass + '\n' + (hardware ? 'esp32-01:' + espPass + '\n' : ''));
try {
  run(path.join(mosq, 'mosquitto_passwd.exe'), ['-U', 'passwd']);
} catch (e) {
  fs.rmSync(path.join(work, 'passwd'), { force: true });
  throw e;
}

// Chỉ hai MQTT client trong bản mẫu tin chứng chỉ này, không cài vào Windows.
write('openssl.cnf', `[req]
distinguished_name=dn
prompt=no
x509_extensions=v3
[dn]
CN=localhost
[v3]
subjectAltName=DNS:localhost,IP:127.0.0.1
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
`);
run('openssl.exe', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365',
  '-config', 'openssl.cnf', '-keyout', 'server.key', '-out', 'server.crt', '-quiet']);
write('mosquitto.conf', `per_listener_settings true
listener 8883 127.0.0.1
certfile server.crt
keyfile server.key
tls_version tlsv1.2
listener_allow_anonymous false
password_file passwd
acl_file ../${brokerDir}/acl
${wifi ? `listener 8884 ${target}
certfile lan.crt
keyfile lan.key
tls_version tlsv1.2
listener_allow_anonymous false
password_file passwd
acl_file ../${brokerDir}/acl
` : ''}${hasLab ? `listener 18884 127.0.0.1
listener_allow_anonymous true
acl_file ../${brokerDir}/acl_lab
` : ''}persistence false
log_dest stdout
`);

const mqtt = { MQTT_URL: 'mqtts://127.0.0.1:8883', MQTT_CA: path.join(work, 'server.crt'), MQTT_BASE: 'vju/nhakinh' };
const web = {
  ...mqtt, MQTT_USER: 'app', MQTT_PASS: appPass, PORT: '3001', HTTP_HOST: host, HTTPS_PORT: '-1',
  DATA_DIR: path.join(work, hardware ? 'hardware-data' : 'data'),
  USERS_FILE: path.join(work, hardware ? 'hardware-users.json' : 'users.json'),
  SHOW_TEST_PASSWORDS: hardware ? '0' : '1', HARDWARE_MODE: mode,
};
const classroom = {
  MQTT_URL: 'mqtt://127.0.0.1:18884', MQTT_USER: '', MQTT_PASS: '', MQTT_BASE: 'vju/iot',
  HTTP_HOST: host, PORT: '3100', GROUPS: '8', DATA_DIR: path.join(work, 'lab-data'),
};
if (!fs.existsSync(web.USERS_FILE)) {
  run(node, ['tools/user.js', 'init'], { cwd: app, env: { ...process.env, ...web } });
}

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  fs.unwatchFile(marker);
  fs.rmSync(marker, { force: true });
  for (const child of children) child.kill();
}
function start(cwd, args, env, exe = node) {
  const child = spawn(exe, args, {
    cwd, windowsHide: true, env: { ...process.env, ...env }, stdio: ['ignore', 'inherit', 'inherit'],
  });
  children.add(child);
  child.on('error', (err) => { console.error(err.message); stop(1); });
  child.on('exit', (code) => {
    children.delete(child);
    if (!stopping) { console.error(args[0], 'đã thoát, mã', code); stop(1); }
  });
}
write('running', String(process.pid));
fs.watchFile(marker, { interval: 500 }, (stat) => { if (!stat.nlink) stop(); });
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
start(work, ['-c', 'mosquitto.conf'], {}, path.join(mosq, 'mosquitto.exe'));
start(app, ['server.js'], web);
if (hardware) console.log('Tài khoản riêng cho phần cứng nằm tại', path.join(web.DATA_DIR, 'accounts-app.local'));
if (mode === 'usb') start(app, ['tools/usb-mqtt.js'], { ...mqtt, ESP_PORT: target, ESP_PASS: espPass });
if (hasLab) start(lab, ['server.js'], classroom);
start(app, ['tools/sim_esp32.js'], { ...mqtt, SIM_DEVICE: 'sim-01', SIM_USER: 'sim-01', SIM_PASS: simPass, SIM_DROP_ACK: '0' });
if (hasLab) start(lab, ['tools/sim_nhom.js', classroom.GROUPS], classroom);
console.log('Nhà kính http://127.0.0.1:3001/' + (hasLab ? '  |  Lớp học http://127.0.0.1:3100/' : ''));
