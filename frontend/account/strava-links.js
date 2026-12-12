export const stravaCallback = 'nutrimate://oauth/strava';

export function parseStravaCallback(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'nutrimate:' || parsed.host !== 'oauth' || parsed.pathname !== '/strava' ||
        parsed.username || parsed.password || parsed.hash) return null;
    const statuses = parsed.searchParams.getAll('status');
    return statuses.length === 1 && ['connected', 'error'].includes(statuses[0]) ? statuses[0] : null;
  } catch {
    return null;
  }
}
