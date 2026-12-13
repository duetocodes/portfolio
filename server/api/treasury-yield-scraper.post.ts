import { CalendarDate, endOfMonth, endOfYear, startOfMonth, startOfYear } from '@internationalized/date';
import { z } from 'zod';
import type { TreasuryChartRowData } from '~~/schema-types/treasury-yield-visualiser';
import { TreasuryChartRowDataSchema, TreasuryYieldPayloadSchema } from '~~/schema-types/treasury-yield-visualiser';

const TREASURY_URL = 'https://home.treasury.gov';
const ARCHIVE_PATH = '/resource-center/data-chart-center/interest-rates/daily-treasury-rate-archives';
const ARCHIVE_FIRST_YEAR = 1990;
const ARCHIVE_LAST_YEAR = 2023;
const latestPublicationSchema = z.object({
  complete: z.literal(true),
  legacy_type: z.literal('daily_treasury_yield_curve'),
  effective_date: TreasuryChartRowDataSchema.shape.date,
});

type Period = {
  firstYear: number
  lastYear: number
};

export default defineEventHandler(async (event) => {
  const { from, to, searchBy } = await readValidatedBody(event, TreasuryYieldPayloadSchema.parse);
  const fromDate = new CalendarDate(from.year, from.month, from.day);
  const toDate = new CalendarDate(to.year, to.month, to.day);
  const start = (searchBy === 0 ? startOfYear(fromDate) : startOfMonth(fromDate)).toString();
  const requestedEnd = (searchBy === 0 ? endOfYear(toDate) : endOfMonth(toDate)).toString();

  try {
    if (to.year < ARCHIVE_FIRST_YEAR) return [];

    const publication = await fetchTreasury('/api/rates/daily_treasury_yield_curve/current.json');
    const { effective_date: publishedThrough } = latestPublicationSchema.parse(await publication.json());
    const today = new Date().toISOString().slice(0, 10);
    if (publishedThrough < `${ARCHIVE_FIRST_YEAR}-01-02` || publishedThrough > today) {
      throw new Error('Invalid Treasury publication date');
    }

    const end = requestedEnd < publishedThrough ? requestedEnd : publishedThrough;
    if (start > end) return [];

    const firstYear = Math.max(from.year, ARCHIVE_FIRST_YEAR);
    const lastYear = Number(end.slice(0, 4));
    const periods: Period[] = [];
    if (firstYear <= ARCHIVE_LAST_YEAR) {
      periods.push({ firstYear: ARCHIVE_FIRST_YEAR, lastYear: ARCHIVE_LAST_YEAR });
    }
    for (let year = Math.max(firstYear, ARCHIVE_LAST_YEAR + 1); year <= lastYear; year++) {
      periods.push({ firstYear: year, lastYear: year });
    }

    const files = await Promise.all(periods.map(fetchTreasuryCsv));
    return files.flat()
      .filter(({ date }) => date >= start && date <= end)
      .sort((a, b) => a.date.localeCompare(b.date));
  }
  catch (cause) {
    throw createError({
      statusCode: 502,
      statusMessage: 'Unable to load Treasury yield data',
      cause,
    });
  }
});

const fetchTreasury = async (path: string) => {
  const response = await fetch(`${TREASURY_URL}${path}`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) {
    throw new Error(`Treasury resource ${path} returned HTTP ${response.status}`);
  }
  return response;
};

const fetchTreasuryCsv = async ({ firstYear, lastYear }: Period): Promise<TreasuryChartRowData[]> => {
  const period = firstYear === lastYear ? String(firstYear) : `${firstYear}-${lastYear}`;
  const response = await fetchTreasury(`${ARCHIVE_PATH}/par-yield-curve-rates-${period}.csv`);
  const [header = '', ...lines] = (await response.text()).trim().split(/\r?\n/);
  const headers = splitCsvLine(header).map(column => column.toLowerCase());
  const [date = -1, threeMonth = -1, twoYear = -1, tenYear = -1] = ['date', '3 mo', '2 yr', '10 yr'].map(column => headers.indexOf(column));
  if ([date, threeMonth, twoYear, tenYear].some(index => index < 0)) {
    throw new Error('Treasury CSV is missing required columns');
  }

  const rows: TreasuryChartRowData[] = [];
  const seenDates = new Set<string>();
  for (const line of lines) {
    if (!line.trim()) continue;

    const cells = splitCsvLine(line);
    if (cells.length !== headers.length) {
      throw new Error('Treasury CSV has an invalid row length');
    }

    const [, month, day, year] = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(cells[date] ?? '') ?? [];
    const isoDate = TreasuryChartRowDataSchema.shape.date.parse(
      `${year}-${month?.padStart(2, '0')}-${day?.padStart(2, '0')}`,
    );
    if (Number(year) < firstYear || Number(year) > lastYear) {
      throw new Error(`Treasury CSV contains a date outside ${period}`);
    }
    if (seenDates.has(isoDate)) {
      throw new Error(`Treasury CSV repeats ${isoDate}`);
    }
    seenDates.add(isoDate);

    rows.push(TreasuryChartRowDataSchema.parse({
      'date': isoDate,
      '3mth': parseYield(cells[threeMonth] ?? ''),
      '2yr': parseYield(cells[twoYear] ?? ''),
      '10yr': parseYield(cells[tenYear] ?? ''),
    }));
  }
  if (!rows.length) {
    throw new Error(`Treasury CSV does not contain data for ${period}`);
  }
  return rows;
};

const splitCsvLine = (line: string) => {
  // Treasury's date and rate columns contain no embedded commas or line breaks.
  return line.split(',').map(cell => cell.trim().replace(/^"([^"]*)"$/, '$1'));
};

const parseYield = (value: string) => {
  if (!value || value.toLowerCase() === 'n/a') return null;
  if (!/^-?\d+(?:\.\d+)?$/.test(value)) {
    throw new Error('Invalid Treasury yield');
  }
  return Number(value);
};
