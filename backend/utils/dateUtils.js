const LOAN_DAYS = 7;
const DAY_MS = 86400000;

function toTime(iso) {
  return Date.parse(`${iso}T00:00:00Z`);
}

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const time = toTime(value);
  if (Number.isNaN(time)) {
    return false;
  }
  return new Date(time).toISOString().slice(0, 10) === value;
}

function addDays(iso, days) {
  return new Date(toTime(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

function localTodayIso() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

function isSunday(iso) {
  return new Date(toTime(iso)).getUTCDay() === 0;
}

/**
 * Count chargeable late days starting from the day after dueDate up to endDate (inclusive),
 * excluding Sundays.
 */
function countLateDaysExcludingSundays(dueDate, endDate) {
  if (!isValidDate(dueDate) || !isValidDate(endDate)) {
    return 0;
  }
  if (endDate <= dueDate) {
    return 0;
  }
  const totalDays = Math.round((toTime(endDate) - toTime(dueDate)) / DAY_MS);
  const firstLateDayDow = new Date(toTime(dueDate) + DAY_MS).getUTCDay(); // 0 = Sunday
  const fullWeeks = Math.floor(totalDays / 7);
  const remainder = totalDays % 7;

  let sundays = fullWeeks;
  if (remainder > 0 && (firstLateDayDow === 0 || firstLateDayDow + remainder > 7)) {
    sundays += 1;
  }

  return Math.max(0, totalDays - sundays);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatShortDayMonth(iso) {
  if (!isValidDate(iso)) return iso;
  const [, month, day] = iso.split('-');
  return `${day}-${MONTHS[Number(month) - 1]}`;
}

function formatDisplayDate(iso) {
  if (!isValidDate(iso)) return iso;
  const [year, month, day] = iso.split('-');
  return `${day}-${MONTHS[Number(month) - 1]}-${year}`;
}

module.exports = {
  LOAN_DAYS,
  DAY_MS,
  toTime,
  isValidDate,
  addDays,
  localTodayIso,
  isSunday,
  countLateDaysExcludingSundays,
  formatShortDayMonth,
  formatDisplayDate,
};
