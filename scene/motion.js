// Coordinates are on the ground plane. Positive Z points toward the viewer.
export function rail(half, r) {
  const straight = 2 * half,
    arc = Math.PI * r,
    length = 2 * (straight + arc);
  function at(t) {
    t = ((t % length) + length) % length;
    const back = t >= length / 2;
    if (back) t -= length / 2;
    const turn = Math.max(0, (t - straight) / r);
    const x = turn ? half + r * Math.sin(turn) : t - half;
    return back
      ? [-x, -r * Math.cos(turn), turn + Math.PI]
      : [x, r * Math.cos(turn), turn];
  }
  return { length, at };
}

// Use a continuous odometer, including at the lap boundary. Approach and
// depart at constant deceleration and acceleration with a short station stop.
export function timetable(length, speed, platform, start) {
  const ramp = 1.15,
    wait = 1.6;
  const travel = length / speed + ramp;
  const period = travel + wait;
  const startTime = (start - platform) / speed + ramp / 2;
  function distance(time) {
    const cycle = Math.floor((time + startTime) / period);
    const t = time + startTime - cycle * period;
    const origin = platform + cycle * length;
    if (t < ramp) return origin + (speed * t * t) / (2 * ramp);
    if (t < travel - ramp) return origin + speed * (t - ramp / 2);
    if (t < travel)
      return origin + length - (speed * (travel - t) ** 2) / (2 * ramp);
    return origin + length;
  }
  function signalRed(time) {
    const t = (time + startTime) % period;
    return t > travel - 2.5 && t < period - 0.36;
  }
  return { distance, signalRed, period };
}
// The last bend has the opposite curvature to line up with the return bay.
const route = [
  [3.63, 0],
  [(3.3 * Math.PI) / 2, 3.3],
  [8, 0],
  [1.95 * Math.PI, 1.95],
  [5.95, 0],
  [(2.05 * Math.PI) / 2, -2.05],
  [1, 0],
];
export function roadAt(t) {
  // The engine exits facing the camera, passes the platform and loops back to bay one.
  let x = 9.7,
    z = -3.53,
    a = -Math.PI / 2;
  for (const [length, r] of route) {
    const step = Math.min(t, length);
    if (r) {
      x -= r * (Math.sin(a - step / r) - Math.sin(a));
      z -= r * (Math.cos(a - step / r) - Math.cos(a));
      a -= step / r;
    } else {
      x += step * Math.cos(a);
      z -= step * Math.sin(a);
    }
    t -= step;
    if (t <= 0) break;
  }
  return [x, z, a];
}
export const road = {
  at: roadAt,
  length: route.reduce((sum, [d]) => sum + d, 0),
};

// Read wall time independently of the animation timeline. Recompute the local
// hour when the UTC minute changes, including across DST and sleeping tabs.
export function stationClock() {
  const local = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    hourCycle: "h23",
    minute: "2-digit",
  });
  let lastMinute, base;
  return (ms) => {
    const minute = Math.floor(ms / 60000);
    if (minute !== lastMinute) {
      const [h, m] = local.format(ms).split(":").map(Number);
      base = (h % 12) * 3600 + m * 60;
      lastMinute = minute;
    }
    const t = base + (ms % 60000) / 1000;
    return [43200, 3600, 60].map(
      (period) => -Math.PI * 2 * ((t % period) / period),
    );
  };
}

// The school road bends toward the houses. Measure distance along its centre
// so the wheels roll at the same speed going uphill and on the straight.
export function schoolRoute(width, phone) {
  const unit = width / 35.6;
  const rear = phone ? -7.38 : -8.93;
  const length = 44 * unit;
  const radius = 20 * unit;
  const bend = 0.5;
  const at = (d) => {
    const along = d - length / 2;
    const arc = Math.min(Math.max(0, along - 4 * unit) / radius, bend);
    const straight = Math.max(0, along - 4 * unit - bend * radius);
    return [
      Math.min(along, 4 * unit) +
        radius * Math.sin(arc) +
        straight * Math.cos(arc),
      rear + radius * (Math.cos(arc) - 1) - straight * Math.sin(arc),
      arc,
    ];
  };
  const stop = length / 2 + 13.2 * unit;
  const speed = 3.05 * unit,
    brake = 1,
    dwell = 3.2;
  // As on the railway, ease to zero at the stop, wait, then accelerate.
  // Outbound and return use the same travel profile in reverse.
  const trip = length / speed + brake + dwell;
  function position(seconds) {
    const time = (seconds + length / 2 / speed) % (trip * 2);
    const forward = time < trip;
    const t = forward ? time : trip * 2 - time;
    const arrival = stop / speed + brake / 2;
    let d;
    if (t < arrival - brake) d = speed * t;
    else if (t < arrival) d = stop - (speed * (arrival - t) ** 2) / (2 * brake);
    else if (t < arrival + dwell) d = stop;
    else if (t < arrival + dwell + brake)
      d = stop + (speed * (t - arrival - dwell) ** 2) / (2 * brake);
    else d = speed * (t - brake - dwell);
    // Measure from arrival in both directions, even as route distance reverses.
    const stopTime = forward ? t - arrival : arrival + dwell - t;
    const stopped = stopTime >= 0 && stopTime <= dwell;
    // Reverse the opening sequence before pull-away so the arm protects
    // the entire time the passenger doors are open.
    const edge = Math.min(stopTime, dwell - stopTime);
    const ease = (delay, duration) => {
      const u = Math.min(1, Math.max(0, (edge - delay) / duration));
      return u * u * (3 - 2 * u);
    };
    const [x, z, a] = at(d);
    return {
      x,
      z,
      extension: ease(0, 0.46),
      doorOpen: ease(0.48, 0.68),
      flash: stopped ? Math.sin((Math.PI * 2 * stopTime) / 0.8) : 0,
      angle: forward ? a : a + Math.PI,
      travel: forward ? d : 2 * length - d,
    };
  }
  return { length, at, position, trip, stop };
}
