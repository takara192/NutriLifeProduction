export function notificationId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(value) ? value : null;
}

export function notificationFromUrl(url) {
  if (typeof url !== 'string') return null;
  const path = url.match(/^nutrimate:\/\/\/?notifications\/([^/?#]+)(?:[/?#]|$)/i);
  const query = url.split('#')[0].split('?')[1]?.match(/(?:^|&)notification=([^&]+)/);
  const encoded = path?.[1] ?? query?.[1];
  try {
    return encoded ? notificationId(decodeURIComponent(encoded)) : null;
  } catch {
    return null;
  }
}
