const JAKARTA_TIMEZONE = 'Asia/Jakarta';

export function formatCurrency(amount) {
  const numericAmount = Number(amount) || 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(numericAmount);
}

export function formatNumber(value) {
  return new Intl.NumberFormat('id-ID').format(Number(value) || 0);
}

export function formatDateLong(dateInput = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: JAKARTA_TIMEZONE,
  }).format(date);
}

export function formatMovementTimestamp(isoString) {
  const date = new Date(isoString);
  const datePart = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    timeZone: JAKARTA_TIMEZONE,
  }).format(date);
  const timePart = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: JAKARTA_TIMEZONE,
  })
    .format(date)
    .replace(':', '.');

  return `${datePart} · ${timePart}`;
}

export function formatMovementDateTimeParts(isoString) {
  const date = new Date(isoString);
  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: JAKARTA_TIMEZONE,
  }).formatToParts(date);

  const getPart = (type) => parts.find((part) => part.type === type)?.value ?? '';

  return {
    date: `${getPart('day')}/${getPart('month')}/${getPart('year')}`,
    time: `${getPart('hour')}:${getPart('minute')}`,
  };
}

export function getJakartaDateParts(isoString) {
  const date = new Date(isoString);
  const parts = new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    timeZone: JAKARTA_TIMEZONE,
  }).formatToParts(date);

  const day = Number(parts.find((part) => part.type === 'day')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  return { day, month, year };
}

export function getJakartaMonthYear(isoString) {
  const { month, year } = getJakartaDateParts(isoString);
  return { month, year };
}

