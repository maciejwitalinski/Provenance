import { addMonths, isIsoDate, todayIso } from './dates.js';

describe('isIsoDate', () => {
  it.each(['2024-02-29', '2025-01-01', '1999-12-31'])('accepts %s', (value) => {
    expect(isIsoDate(value)).toBe(true);
  });

  it.each(['2023-02-29', '2024-13-01', '2024-1-1', 'not-a-date', '2024-02-30', ''])('rejects %s', (value) => {
    expect(isIsoDate(value)).toBe(false);
  });
});

describe('addMonths', () => {
  it('adds whole months', () => {
    expect(addMonths('2024-01-15', 2)).toBe('2024-03-15');
  });

  it('clamps the day to the target month length', () => {
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2023-01-31', 1)).toBe('2023-02-28');
    expect(addMonths('2024-03-31', 1)).toBe('2024-04-30');
  });

  it('crosses year boundaries in both directions', () => {
    expect(addMonths('2024-11-15', 3)).toBe('2025-02-15');
    expect(addMonths('2024-12-31', 1)).toBe('2025-01-31');
    expect(addMonths('2025-01-10', -3)).toBe('2024-10-10');
  });
});

describe('todayIso', () => {
  it('returns a valid ISO date', () => {
    expect(isIsoDate(todayIso())).toBe(true);
  });
});