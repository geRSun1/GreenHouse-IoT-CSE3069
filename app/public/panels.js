import { canJoin } from './history.js';

const $ = s => document.querySelector(s);
const menuLinks = [...document.querySelectorAll('.side nav a')];
function toggleMenu(open) {
  document.body.classList.toggle('menu-open', open);
  $('#openSide').setAttribute('aria-expanded', String(open));
  $('#shade').hidden = !open;
  $('main').inert = open;
  if (open) $('#closeSide').focus();
}
$('#openSide').onclick = () => toggleMenu(true);
$('#closeSide').onclick = $('#shade').onclick = () => { toggleMenu(false); $('#openSide').focus(); };
matchMedia('(max-width:1090px)').addEventListener('change', () => toggleMenu(false));
addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!$('#shade').hidden) $('#closeSide').click();
    $('.exports').open = false;
    $('#perm').hidden = true;
    $('#accountBtn').setAttribute('aria-expanded', 'false');
  }
});
const mark = link => {
  for (const el of menuLinks) {
    if (el === link) el.setAttribute('aria-current','location');
    else el.removeAttribute('aria-current');
  }
};
for (const link of menuLinks) link.onclick = () => {
  toggleMenu(false); mark(link);
  if (link.hash === '#technical') $('#technical').open = true;
};
function track() {
  const end = window.innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
  const reached = menuLinks.filter(a => !a.hidden && $(a.hash).getBoundingClientRect().top <= 90);
  const hash = menuLinks.find(a => a.hash === location.hash && !a.hidden);
  mark(end && hash && $(hash.hash).getBoundingClientRect().top < innerHeight ? hash :
    end && $('#technical').open ? menuLinks.at(-1) : reached.at(-1) || menuLinks[0]);
}
addEventListener('scroll', track, { passive: true });
$('#technical').addEventListener('toggle', track);
if (location.hash === '#technical') $('#technical').open = true;
$('#accountBtn').onclick = () => {
  $('#perm').hidden = !$('#perm').hidden;
  $('#accountBtn').setAttribute('aria-expanded', String(!$('#perm').hidden));
};
addEventListener('click', e => {
  if (!e.target.closest('.me')) {
    $('#perm').hidden = true;
    $('#accountBtn').setAttribute('aria-expanded','false');
  }
  if (!e.target.closest('.exports') || e.target.closest('.exports a')) $('.exports').open = false;
});

let timer;
export function feedback(text, error = false) {
  clearTimeout(timer);
  $('#sent').textContent = text;
  $('#sent').classList.toggle('error', error);
  $('#toast').hidden = !text || $('#cfg').open;
  $('#cfgStatus').textContent = $('#cfg').open ? text : '';
  $('#cfgStatus').classList.toggle('error',error);
  timer = setTimeout(() => { $('#toast').hidden = true; }, error ? 9000 : 3600);
}
$('#clearMsg').onclick = () => feedback('');
$('#cfgClose').onclick = () => $('#cfg').close();
$('#cfgOpen').onclick = () => {
  feedback('');
  $('#cfg').showModal();
};
$('#cfg').onclick = e => {
  if (e.target !== $('#cfg')) return;
  const r = e.target.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.target.close();
};

function spark(canvas, device, index, color) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const scale = devicePixelRatio || 1;
  canvas.width = w * scale; canvas.height = h * scale;
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  const pts = (device?.hist || []).slice(-32);
  const vals = pts.map(p => p[index]).filter(Number.isFinite);
  if (vals.length < 2) return;
  const min = Math.min(...vals), max = Math.max(...vals);
  const x = p => 2 + (p[0] - pts[0][0]) / Math.max(1, pts.at(-1)[0] - pts[0][0]) * (w - 4);
  const y = p => max === min ? h/2 : h-5-(p[index]-min)/(max-min)*(h-10);
  const fill = g.createLinearGradient(0,0,0,h);
  fill.addColorStop(0,color+'38'); fill.addColorStop(1,color+'00');
  let prev;
  for (const p of pts) {
    if (!Number.isFinite(p[index])) { prev = null; continue; }
    if (canJoin(prev,p,device.incidents||[])) {
      g.beginPath(); g.moveTo(x(prev),y(prev)); g.lineTo(x(p),y(p));
      g.strokeStyle = color; g.lineWidth = 1.8; g.lineCap = 'round'; g.stroke();
      g.lineTo(x(p),h); g.lineTo(x(prev),h); g.closePath();
      g.fillStyle = fill; g.fill();
    }
    prev = p;
  }
}

let water = 25, waterTime = 0, lastDevice;
export function panels({ current, device: d, tele: x, connection: c }, simulated, mode) {
  const p = x?.pump || {}, on = c.ready && p.st === 'CHAY';
  const fan = c.ready && x?.fan?.on;
  $('#live').textContent = c.ready ? 'Trực tiếp' : 'Gián đoạn';
  $('#live').dataset.off = String(!c.ready);
  $('#day').textContent = new Date().toLocaleDateString('vi-VN',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  $('#connection').classList.toggle('issue', !!(c.ready && (x?.code || x?.valid===false)));
  if (c.ready && (x?.code || x?.valid===false)) {
    $('#connectionTitle').textContent = 'Cảm biến chưa có dữ liệu hợp lệ';
    $('#connectionDetail').textContent = 'Chưa thể bật bơm hoặc quạt. Kiểm tra số đo và mã lỗi của thiết bị.';
  }
  $('#locked').hidden = !x?.lock;
  $('#lockOn').hidden = !!x?.lock;
  $('#lockOff').hidden = !x?.lock;
  $('#lockOn').title = 'Dừng bơm, tắt quạt và khóa hai thiết bị';
  $('#labNav').hidden = current !== 'sim-01';
  $('#quickTarget').textContent = simulated ? 'Mô phỏng' : current === 'esp32-01' ? 'Phần cứng' : current || 'Chờ kết nối';
  $('#pumpDot').classList.toggle('active',on);
  $('#pumpDot').classList.toggle('failed',!!(c.ready && p.st==='LOI'));
  $('#fanDot').classList.toggle('active',!!fan);
  $('#fanIcon').classList.toggle('running',!!fan);
  $('#modeBadge').textContent = !c.ready ? 'Chờ dữ liệu mới' : mode==='auto' ? 'Chế độ tự động' : 'Chế độ thủ công';
  $('#modeManual').setAttribute('aria-pressed',String(mode==='manual'));
  $('#modeAuto').setAttribute('aria-pressed',String(mode==='auto'));
  $('#cfgTarget').textContent = $('#dev').selectedOptions[0]?.textContent || 'Chờ thiết bị';
  $('#cfgInfo').textContent = 'Thời gian chạy 3–20 giây, nghỉ 0–600 giây. ' +
    (current==='esp32-01'?'Bơm thật chỉ hỗ trợ bật hoặc tắt.':'Công suất mô phỏng 1–100%.');
  $('#cfgOpen').disabled = on;
  if (on && $('#cfg').open) $('#cfg').close();
  $('#runBar').max = p.lim || 20;
  $('#runBar').value = on ? (p.el || 0) + Math.floor(c.age/1000) : 0;
  if (p.st === 'DUNG' && !p.cool && c.ready) $('#pinfo').textContent = 'Tối đa '+p.lim+' giây';
  $('#pumpMetricInfo').textContent = !x ? 'Chờ dữ liệu' : !c.ready ? 'Trạng thái gần nhất' :
    on ? $('#pinfo').textContent : p.cool > 0 ? 'Nghỉ thêm '+p.cool+' giây' : p.st==='LOI'?'Cần xác nhận lỗi':'Giới hạn '+p.lim+' giây';
  if (x?.valid && c.ready && simulated) $('#sensorState').textContent = x.src==='test' ? 'Nhiệt độ thử nghiệm' : 'Dữ liệu mô phỏng';
  if (simulated) $('#pumpTarget').textContent = 'Công suất '+(p.duty ?? '–')+'%';
  $('#pmsg').hidden = p.st !== 'LOI';
  $('#pmsg').title = p.msg || '';
  $('#pst').title = p.msg || '';
  $('#fanInfo').hidden = mode !== 'auto';
  if (!x?.lock && c.ready && p.st==='DUNG' && !p.cool && !x?.code) $('#pumpHint').textContent = 'Tự dừng sau '+p.lim+' giây, nghỉ '+p.cd+' giây.';
  if (!c.ready && x) $('#pumpHint').textContent = 'Trạng thái gần nhất. Đang chờ dữ liệu mới.';
  spark($('#tempLine'),d,1,'#eb8149');
  spark($('#humidLine'),d,2,'#398ce3');
  const now = performance.now();
  if (current !== lastDevice) { water = 25; lastDevice = current; waterTime = now; }
  const dt = Math.min(2, (now-waterTime)/1000);
  if (c.ready) water += ((on?20:25)-water)*(1-Math.exp(-.3*dt));
  waterTime = now;
  $('#wBar').style.width = (c.ready?water:0)+'%';
  $('#wPct').textContent = c.ready ? Math.round(water)+'%' : '–';
}
