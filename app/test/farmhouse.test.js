import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMessage, controlAllowed } from '../public/ui-state.js';
import { canJoin } from '../public/history.js';
import { evaluate, commandFor } from '../rules.js';

test('Dữ liệu gửi bù chèn đúng giờ đo và không cập nhật trạng thái điều khiển', () => {
  const state = { devices: {} };
  const put = (ts, kind, seq, on) => applyMessage(state, { dev: 'sim-01', ts, kind,
    data: { t: seq, h: 61, seq, boot: 2, replay: kind === 'replay', pump: { out: on * 100 }, fan: { on }, rssi: -63 } });
  put(1000, 'telemetry', 1, 0);
  put(5000, 'telemetry', 3, 0);
  put(3000, 'replay', 2, 1);
  put(3000, 'replay', 2, 1);
  const d = state.devices['sim-01'];
  assert.deepEqual(d.hist.map(p => p[0]), [1000, 3000, 5000]);
  assert.deepEqual(d.hist[1].slice(3,7), [100,1,-63,1]);
  assert.equal(d.teleAt, 5000);
  assert.equal(d.tele.fan.on, 0);
  assert.equal(canJoin(d.hist[0],d.hist[1],[]),true);
  assert.equal(canJoin(d.hist[0],d.hist[1],[{kind:'power',start:1500,end:2500}]),false);
  assert.equal(canJoin(d.hist[0],d.hist[1].map((v,i)=>i===7?3:v),[]),false);
});

test('Quạt độc lập với LED xanh và lệnh mở tải bị khóa khi cảm biến lỗi', () => {
  const x = { t: 31, ledG: 1, auto: 1, fan: { on: 0 }, code: 0, valid: true, pump: { st: 'DUNG' } };
  const r = evaluate(x, 10, {mode:'auto', now:50});
  assert.equal(r.decision,'on');
  assert.equal(commandFor(r.decision, undefined, 'fan').fan, 1);
  for (const key of ['start','fanOn']) {
    assert.equal(controlAllowed({ready:true}, x, key), true);
    assert.equal(controlAllowed({ready:true}, {...x,lock:1}, key), false);
    assert.equal(controlAllowed({ready:true}, {...x,valid:false}, key), false);
  }
  assert.equal(controlAllowed({ready:true}, x, 'fanOff', true),true);
});
