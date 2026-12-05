import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';

dayjs.extend(utc);

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const isIsoDate = (value: string): boolean => {
  if (!ISO_DATE_PATTERN.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export const todayIso = (): string => new Date().toISOString().slice(0, 10);

/**
 * Adds calendar months to an ISO date (YYYY-MM-DD) in UTC. When the target
 * month has fewer days, the day is clamped to its last day
 * (e.g. 2024-01-31 + 1 month = 2024-02-29).
 */
export const addMonths = (isoDate: string, months: number): string =>
  dayjs.utc(isoDate).add(months, 'month').format('YYYY-MM-DD');