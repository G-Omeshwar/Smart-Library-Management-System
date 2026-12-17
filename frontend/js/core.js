'use strict';

const LEGACY_KEY = 'smartLibrary.v1';
const LOAN_DAYS = 7;
const FINE_PER_DAY = 2;
const DAY_MS = 86400000;
const $ = selector => document.querySelector(selector);

/* ---------- Dates & Formatting ---------- */
const toTime = iso => Date.parse(`${iso}T00:00:00Z`);

const isDate = value =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(toTime(value)) &&
  new Date(toTime(value)).toISOString().slice(0, 10) === value;

const addDays = (iso, days) =>
  new Date(toTime(iso) + days * DAY_MS).toISOString().slice(0, 10);

const localToday = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function countLateDaysExcludingSundays(dueDate, endDate) {
  if (!isDate(dueDate) || !isDate(endDate) || endDate <= dueDate) return 0;
  const totalDays = Math.round((toTime(endDate) - toTime(dueDate)) / DAY_MS);
  const firstDow = new Date(toTime(dueDate) + DAY_MS).getUTCDay();
  const fullWeeks = Math.floor(totalDays / 7);
  const remainder = totalDays % 7;
  let sundays = fullWeeks;
  if (remainder > 0 && (firstDow === 0 || firstDow + remainder > 7)) {
    sundays += 1;
  }
  return Math.max(0, totalDays - sundays);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const show = iso => {
  if (!isDate(iso)) return String(iso || '');
  const [year, month, day] = iso.split('-');
  return `${day}-${MONTHS[Number(month) - 1]}-${year}`;
};

const shortDayMonth = iso => {
  if (!isDate(iso)) return String(iso || '');
  const [, month, day] = iso.split('-');
  return `${day}-${MONTHS[Number(month) - 1]}`;
};

const paiseToRupees = paise => Number(paise || 0) / 100;

/* ---------- Client State Container (hydrated from MongoDB API) ---------- */
const state = {
  books: [],
  students: {},
  issues: [],
  reservations: [],
  report: null,
  auditLogs: [],
  today: localToday(),
  editingBookId: null,
  blockedBanner: '',
  successBanner: '',
  recentFinePaid: {},
  loading: false,
};

function readLegacyLocalStorage() {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.books) && Array.isArray(parsed.loans)) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

function generateIdempotencyKey() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
