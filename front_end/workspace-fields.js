export function today() {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return [now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate()]
    .map((part) => String(part).padStart(2, '0')).join('-');
}

export function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function dateLabel(value) {
  return value.split('-').reverse().join('/');
}
