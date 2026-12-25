// Zeit-Helfer. Alles rechnet in deutscher Zeit (Europe/Berlin),
// egal in welcher Zeitzone der Server steht.

const TZ = "Europe/Berlin";
const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_DE = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  weekday: "short",
});

export function berlinNow(date = new Date()) {
  const p = Object.fromEntries(formatter.formatToParts(date).map((x) => [x.type, x.value]));
  const jsWeekday = WEEKDAYS_SHORT.indexOf(p.weekday); // 0 = Sonntag
  const hour = Number(p.hour);
  const minute = Number(p.minute);
  return {
    iso: date.toISOString(),
    day: `${p.year}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}`,
    minutes: hour * 60 + minute,
    weekday: jsWeekday === 0 ? 7 : jsWeekday, // 1 = Montag ... 7 = Sonntag
    weekdayName: WEEKDAYS_DE[jsWeekday],
  };
}

export function addDays(day, n) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Montag der Woche, in der "day" liegt (weekday: 1 = Montag ... 7 = Sonntag)
export function mondayOf(day, weekday) {
  return addDays(day, -(weekday - 1));
}

export function parseTimeToMinutes(text, fallback) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text || "").trim());
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return fallback;
  return h * 60 + min;
}

export function formatDayDE(day) {
  const [y, m, d] = day.split("-");
  return `${d}.${m}.${y}`;
}
