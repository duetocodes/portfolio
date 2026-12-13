import { CalendarDate, endOfMonth, endOfYear, startOfMonth, startOfYear } from '@internationalized/date';
import { z } from 'zod';
import type { TreasuryChartRowData } from '~~/schema-types/treasury-yield-visualiser';
import { TreasuryChartRowDataSchema, TreasuryYieldPayloadSchema } from '~~/schema-types/treasury-yield-visualiser';

const TREASURY_URL = 'https://home.treasury.gov';
const ARCHIVE_PATH = '/resource-center/data-chart-center/interest-rates/daily-treasury-rate-archives';
const COVERAGE_PATH = `${ARCHIVE_PATH}/legacy-feeds/daily_treasury_yield_curve/csv`;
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
type DateRange = {
  start: string
  end: string
};
type CsvRows = Map<string, TreasuryChartRowData | null>;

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

    const files = await Promise.all(periods.map(period => fetchVerifiedPeriod(period, { start, end })));
    const rows = files.flat().sort((a, b) => a.date.localeCompare(b.date));
    if (end === publishedThrough && rows.at(-1)?.date !== publishedThrough) {
      throw new Error('Latest published Treasury yield is missing');
    }
    return rows;
  }
  catch (cause) {
    throw createError({
      statusCode: 502,
      statusMessage: 'Unable to load Treasury yield data',
      cause,
    });
  }
});

async function fetchVerifiedPeriod({ firstYear, lastYear }: Period, { start, end }: DateRange) {
  const annual = firstYear === lastYear;
  const period = annual ? String(firstYear) : `${firstYear}-${lastYear}`;
  const [rows, coverage] = await Promise.all([
    fetchTreasuryCsv(`${ARCHIVE_PATH}/par-yield-curve-rates-${period}.csv`),
    fetchTreasuryCsv(annual ? `${COVERAGE_PATH}/year/${period}.csv` : `${COVERAGE_PATH}/all/all.csv`),
  ]);
  const inPeriod = (date: string) => date >= `${firstYear}-01-01` && date <= `${lastYear}-12-31`;

  if (!rows.size || [...rows.keys()].some(date => !inPeriod(date))) {
    throw new Error(`Treasury CSV does not contain data for ${period}`);
  }
  const periodCoverage = [...coverage].filter(([date]) => inPeriod(date));
  if (!periodCoverage.length || (annual && periodCoverage.length !== coverage.size)) {
    throw new Error(`Treasury publication coverage is invalid for ${period}`);
  }

  const selected = [...rows].filter(([date]) => date >= start && date <= end);
  const expected = periodCoverage.filter(([date]) => date >= start && date <= end);
  if (selected.length !== expected.length) {
    throw new Error(`Treasury CSV dates do not match publication coverage for ${period}`);
  }

  return expected.map(([date, reference]) => {
    const row = rows.get(date);
    if (!row || !reference
      || row['3mth'] !== reference['3mth']
      || row['2yr'] !== reference['2yr']
      || row['10yr'] !== reference['10yr']) {
      throw new Error(`Treasury yields are missing or disagree for ${date}`);
    }
    return row;
  });
}

async function fetchTreasury(path: string) {
  const response = await fetch(`${TREASURY_URL}${path}`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) {
    throw new Error(`Treasury resource ${path} returned HTTP ${response.status}`);
  }
  return response;
}

async function fetchTreasuryCsv(path: string): Promise<CsvRows> {
  const response = await fetchTreasury(path);
  const [header = '', ...lines] = (await response.text()).trim().split(/\r?\n/);
  const headers = splitCsvLine(header).map(column => column.toLowerCase());
  const [date = -1, threeMonth = -1, twoYear = -1, tenYear = -1] = ['date', '3 mo', '2 yr', '10 yr'].map(column => headers.indexOf(column));
  if ([date, threeMonth, twoYear, tenYear].some(index => index < 0)) {
    throw new Error('Treasury CSV is missing required columns');
  }

  const rows: CsvRows = new Map();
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
    if (seenDates.has(isoDate)) {
      throw new Error(`Treasury CSV repeats ${isoDate}`);
    }
    seenDates.add(isoDate);

    // The archives can contain dates with a placeholder row and no published yields.
    if (cells.every((cell, index) => index === date || isMissingYield(cell))) continue;

    const rate3m = parseYield(cells[threeMonth] ?? '');
    const rate2y = parseYield(cells[twoYear] ?? '');
    const rate10y = parseYield(cells[tenYear] ?? '');
    rows.set(isoDate, rate3m === null || rate2y === null || rate10y === null
      ? null
      : TreasuryChartRowDataSchema.parse({
          'date': isoDate,
          '3mth': rate3m,
          '2yr': rate2y,
          '10yr': rate10y,
        }));
  }
  return rows;
}

function splitCsvLine(line: string) {
  // Treasury's date and rate columns contain no embedded commas or line breaks.
  return line.split(',').map(cell => cell.trim().replace(/^"([^"]*)"$/, '$1'));
}

function isMissingYield(value: string) {
  return !value || value.toLowerCase() === 'n/a';
}

function parseYield(value: string) {
  if (isMissingYield(value)) return null;
  if (!/^-?\d+(?:\.\d+)?$/.test(value)) {
    throw new Error('Invalid Treasury yield');
  }
  return Number(value);
}
