// Dùng chung cho máy chủ, trang tổng quan và mô hình 3D.
export function insertSample(hist, ts, data) {
  const sample = [ts, data.t ?? null, data.h ?? null, data.pump?.out ?? null, data.fan?.on ?? null,
    data.rssi ?? null, data.replay ? 1 : 0, data.boot ?? null, data.seq ?? null, data.period || 5];
  let at = hist.length;
  while (at && hist[at - 1][0] > ts) at--;
  if (data.seq != null && data.boot != null && hist.slice(Math.max(0, at - 2), at + 2)
    .some(p => p[7] === data.boot && p[8] === data.seq)) return;
  hist.splice(at, 0, sample);
  if (hist.length > 1440) hist.shift();
}

export function addIncident(list, entry) {
  if (!entry?.kind || !Number.isFinite(entry.start) || !Number.isFinite(entry.end)) return;
  if (!list.some(v => v.start === entry.start && v.kind === entry.kind)) list.push(entry);
  if (list.length > 80) list.shift();
}

export function canJoin(left, right, incidents) {
  if (!left || left[7] !== right[7] || right[0] - left[0] > 2400 * Math.max(left[9] || 5, right[9] || 5)) return false;
  return !incidents.some(v => v.kind === 'power' && v.start < right[0] && v.end > left[0]);
}
