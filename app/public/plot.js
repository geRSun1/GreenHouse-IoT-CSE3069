import { canJoin } from './history.js';

const $ = id => document.getElementById(id);
const canvas = $('chart');
const fmt = ts => new Date(ts).toLocaleTimeString('vi-VN', { hour12: false });
const names = { network: 'Mất mạng', jitter: 'Mạng chập chờn', power: 'Mất điện' };
const views = {
  climate: ['Nhiệt độ · °C', 'Độ ẩm · %'],
  loads: ['Đầu ra bơm · %', 'Quạt · 0/1'],
  signal: ['RSSI · dBm', ''],
};
let view = 'climate', pointer = null, last = {};
const refresh = () => drawChart(last);
$('range').onchange = refresh;
for (const b of document.querySelectorAll('[data-plot]')) b.onclick = () => {
  view = b.dataset.plot;
  for (const btn of document.querySelectorAll('[data-plot]')) {
    btn.classList.toggle('on', btn === b);
    btn.setAttribute('aria-pressed', String(btn === b));
  }
  refresh();
};
canvas.onpointermove = canvas.onpointerdown = e => { pointer = e.offsetX; refresh(); };
canvas.onpointerleave = () => { pointer = null; refresh(); };

export function drawChart(device = {}) {
  last = device;
  const W = canvas.clientWidth, H = canvas.clientHeight, dpr = devicePixelRatio || 1;
  if (!W || !H) return;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr);
  const L = 35, R = W - 32, top = 16, base = H - 26, now = Date.now();
  const from = now - Number($('range').value) * 60000;
  const X = ts => L + (ts - from) * (R - L) / (now - from);
  const points = (device.hist || []).filter(p => p[0] >= from && p[0] <= now);
  const incidents = (device.incidents || []).filter(i => i.start <= now && i.end >= from);
  const [a,b] = views[view];
  $('legendA').textContent = a;
  $('legendB').textContent = b;
  $('legendB').hidden = !b;
  const replay = points.filter(p => p[6]).length;
  $('plotSummary').textContent = points.length + ' mẫu · ' + replay + ' mẫu gửi bù';
  canvas.setAttribute('aria-label', [a,b,$('plotSummary').textContent].filter(Boolean).join(', '));
  const temps = points.map(p => p[1]).filter(Number.isFinite);
  const humid = points.map(p=>p[2]).filter(Number.isFinite);
  const extent = (vs, margin, fallback) => {
    if (!vs.length) return fallback;
    const min = Math.min(...vs), max = Math.max(...vs);
    const step = Math.max(1, Math.ceil((max-min+2*margin)/4));
    const start = Math.floor((min+max)/2)-2*step;
    return [start, start+4*step];
  };
  const [tMin,tMax] = extent(temps,1.4,[20,32]);
  const [hMin,hMax] = extent(humid,3,[20,100]);
  const lo = view === 'climate' ? tMin : view === 'signal' ? -100 : 0;
  const hi = view === 'climate' ? tMax : view === 'signal' ? -20 : 100;
  const Y = (v, right) => base - (base-top) * (right ? (view === 'loads' ? v : (v-hMin)/(hMax-hMin)) : (v-lo)/(hi-lo));
  g.font = '500 11px "Manrope Variable", sans-serif'; g.fillStyle = '#6e8383'; g.textAlign = 'center';
  for (let i = 0; i <= 4; i++) {
    const y = base - i * (base - top) / 4;
    g.strokeStyle = '#d8e4e2'; g.setLineDash([4,5]); g.beginPath(); g.moveTo(L,y); g.lineTo(R,y); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#a85829'; g.fillText(Math.round(lo + i*(hi-lo)/4), 17,y+3);
    g.fillStyle = '#2979b7'; if (b && (view !== 'loads' || i % 4 === 0)) g.fillText(view === 'loads' ? i/4 : hMin+i*(hMax-hMin)/4, R+17,y+3);
  }
  g.fillStyle = '#6e8383'; const ticks = W < 430 ? 2 : W < 600 ? 4 : 5;
  for (let i=0; i<=ticks; i++) {
    const ts = from + (now-from)*i/ticks;
    g.fillText(fmt(ts), X(ts), H-6);
  }
  for (const i of incidents) {
    const x = Math.max(L, X(i.start)), width = Math.min(R,X(i.end)) - x;
    g.fillStyle = i.kind === 'power' ? '#d54b5a29' : '#e7ab3133';
    g.fillRect(x, top, width, base-top);
    g.fillStyle = i.kind === 'power' ? '#aa2838' : '#90600f';
    if (width > 52) g.fillText(names[i.kind], x + width/2, top+11, width-3);
  }
  $('plotKey').hidden = !replay && !incidents.length;
  function series(index, color, right) {
    let prev, count = 0;
    g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 2.25; g.lineJoin='round'; g.lineCap='round';
    for (const p of points) {
      if (!Number.isFinite(p[index])) { prev = null; continue; }
      const x = X(p[0]), y = Y(p[index],right) - (right && view === 'loads' ? 3 : 0);
      if (canJoin(prev,p,incidents)) {
        g.beginPath(); g.setLineDash(p[6] || prev[6] ? [4,4] : []);
        const lastY = Y(prev[index],right) - (right && view === 'loads' ? 3 : 0);
        g.moveTo(X(prev[0]),lastY);
        if (view === 'loads') g.lineTo(x,lastY);
        g.lineTo(x,y); g.stroke();
      }
      if (!prev || points.length < 3 || p[6] || p === points.at(-1)) {
        g.beginPath(); g.arc(x,y,p===points.at(-1) ? 3.5 : 2,0,2*Math.PI); g.fill();
      }
      count++; prev = p;
    }
    g.setLineDash([]);
    return count;
  }
  let n = series(view === 'climate' ? 1 : view === 'loads' ? 3 : 5, '#e8783d',false);
  if (b) n += series(view === 'loads' ? 4 : 2,'#398ce3',true);
  if (!n) {
    g.fillStyle = '#62786f';
    g.fillText(view === 'signal' && device.tele?.src === 'usb' ? 'USB không đo RSSI Wi-Fi' : 'Chưa có số đo trong khoảng này', W/2,H/2);
  }
  let note = 'Di chuột hoặc chạm vào biểu đồ để xem số đo.';
  if (pointer !== null && pointer >= L && pointer <= R) {
    const ts = from + (pointer-L)*(now-from)/(R-L);
    const near = points.reduce((best,p) => !best || Math.abs(ts-p[0]) < Math.abs(ts-best[0]) ? p : best, null);
    const outage = incidents.find(i => i.start <= ts && i.end > ts);
    g.strokeStyle = '#7e9389'; g.beginPath(); g.moveTo(pointer,top); g.lineTo(pointer,base); g.stroke();
    if (!near || Math.abs(ts-near[0]) > (near[9] || 5)*1200 || outage?.kind === 'power') {
      note = fmt(ts) + ' · ' + (names[outage?.kind] || 'Gián đoạn') + ' · Không có mẫu';
    } else {
      const val = (i,unit) => Number.isFinite(near[i]) ? near[i]+unit : '—';
      const details = view === 'loads' ? 'Bơm '+val(3,'%')+' · Quạt '+(near[4] == null ? '—' : near[4] ? 'bật' : 'tắt')
        : view === 'signal' ? val(5,' dBm') : val(1,' °C')+' · '+val(2,'%');
      note = fmt(near[0]) + ' · ' + details + (near[6] ? ' · Gửi bù' : '');
    }
  }
  $('sampleInfo').textContent = note;
}

export function renderScenarios(device, enabled, canSend) {
  $('scenarios').hidden = !enabled;
  if (!enabled) return;
  const recent = device?.incidents?.at(-1);
  const left = recent ? Math.ceil((recent.end - Date.now())/1000) : 0;
  for (const el of document.querySelectorAll('[data-case], #duration')) el.disabled = !canSend || left > 0;
  $('scenarioInfo').textContent = left > 0 ? names[recent.kind] + ' · Còn ' + left + ' giây. ' +
    (recent.kind === 'power' ? 'Thiết bị ngừng đo. Hai tải tắt khi cấp điện lại.' : 'Thiết bị vẫn đo và giữ tối đa 30 mẫu trong RAM.')
    : recent?.kind === 'power' ? 'Thiết bị khởi động lại ở trạng thái khóa. Vùng đỏ không có mẫu. Mở khóa khi cần điều khiển.'
    : 'Mất mạng có thể gửi bù tối đa 30 mẫu. Mất điện để lại khoảng trống trên đồ thị. Chỉ quản trị được tạo sự cố.';
}
