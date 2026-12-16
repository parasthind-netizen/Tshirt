import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

const zoneName = (tz: string, at: Date) => {
  if (tz === 'Asia/Kolkata') return 'IST';
  return new Intl.DateTimeFormat('en', { timeZone: tz, timeZoneName: 'short' }).formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? tz;
};

export function formatWhen(value: Date | string | null | undefined, tz: string, withZone = true) {
  if (!value) return 'Not set';
  const at = new Date(value);
  return formatInTimeZone(at, tz, 'd MMM yyyy, h:mm aaa') + (withZone ? ` ${zoneName(tz, at)}` : '');
}

/** Value for <input type="datetime-local"> in the event time zone, and back again. */
export const toLocalInput = (value: Date | string | null | undefined, tz: string) => (value ? formatInTimeZone(new Date(value), tz, "yyyy-MM-dd'T'HH:mm") : '');
export const fromLocalInput = (value: string, tz: string) => (value ? fromZonedTime(value, tz).toISOString() : null);

export function duration(minutes: number) {
  const m = Math.abs(Math.round(minutes));
  if (m < 60) return `${m} min`;
  if (m < 2880) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  const hours = Math.floor((m % 1440) / 60);
  return `${Math.floor(m / 1440)} days${hours ? ` ${hours} h` : ''}`;
}

/** Feedback starts with the event and ends with it. Without dates it is always on. */
export const eventPhase = ({ startsAt, endsAt }: { startsAt: string | null; endsAt: string | null }, now = new Date()) =>
  startsAt && new Date(startsAt) > now ? 'before' : endsAt && new Date(endsAt) <= now ? 'after' : 'during';
