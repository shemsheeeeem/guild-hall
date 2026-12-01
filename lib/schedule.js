// Schedule times for the Guild Hall. Asia/Shanghai is UTC+8 and has no daylight saving.
'use strict';
const OFFSET = 8 * 60 * 60 * 1000;

function shanghaiParts(date) {
  const s = new Date(date.getTime() + OFFSET);
  const dow = s.getUTCDay();
  return {
    y: s.getUTCFullYear(), m: s.getUTCMonth(), d: s.getUTCDate(),
    hh: s.getUTCHours(), mm: s.getUTCMinutes(),
    iso: dow === 0 ? 7 : dow,
  };
}
function atShanghai(y, m, d, hh, mm) {
  return new Date(Date.UTC(y, m, d, hh, mm) - OFFSET);
}
function parseTime(time) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(time || ''));
  if (!m) return null;
  return { hh: Number(m[1]), mm: Number(m[2]) };
}
function nextDaily(time, now) {
  const t = parseTime(time);
  if (!t) return null;
  const p = shanghaiParts(now);
  let slot = atShanghai(p.y, p.m, p.d, t.hh, t.mm);
  if (slot.getTime() <= now.getTime()) slot = new Date(slot.getTime() + 86400000);
  return slot;
}
function nextWeekly(weekday, time, now) {
  const t = parseTime(time);
  const day = Number(weekday);
  if (!t || day < 1 || day > 7) return null;
  const p = shanghaiParts(now);
  const add = (day - p.iso + 7) % 7;
  let slot = new Date(atShanghai(p.y, p.m, p.d, t.hh, t.mm).getTime() + add * 86400000);
  if (slot.getTime() <= now.getTime()) slot = new Date(slot.getTime() + 7 * 86400000);
  return slot;
}
function nextInterval(everyHours, createdAt, now) {
  const step = Number(everyHours) * 3600000;
  if (!(step >= 3600000)) return null;
  const origin = new Date(createdAt).getTime();
  if (Number.isNaN(origin)) return null;
  const t = now.getTime();
  if (t < origin) return new Date(origin);
  const k = Math.floor((t - origin) / step) + 1;
  return new Date(origin + k * step);
}
function nextSlotAfter(schedule, now) {
  const n = now instanceof Date ? now : new Date(now);
  if (schedule.freq === 'daily') return nextDaily(schedule.time, n);
  if (schedule.freq === 'weekly') return nextWeekly(schedule.weekday, schedule.time, n);
  if (schedule.freq === 'interval') return nextInterval(schedule.everyHours, schedule.createdAt, n);
  return null;
}

module.exports = { OFFSET, shanghaiParts, parseTime, nextDaily, nextWeekly, nextInterval, nextSlotAfter };
