import { z } from 'zod';
import type { CalendarDateValue } from '../shared';
import { CalendarDateValueSchema } from '../shared';

const isoDate = z.iso.date();
const toDateString = ({ year, month, day }: CalendarDateValue) =>
  `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const treasuryCalendarDate = CalendarDateValueSchema.refine(
  date => isoDate.safeParse(toDateString(date)).success,
  'Invalid calendar date',
);

export const TreasuryChartRowDataSchema = z.object({
  'date': isoDate,
  '3mth': z.number().nullable(),
  '2yr': z.number().nullable(),
  '10yr': z.number().nullable(),
});
export type TreasuryChartRowData = z.infer<typeof TreasuryChartRowDataSchema>;

export const TreasuryYieldPayloadSchema = z.object({
  from: treasuryCalendarDate,
  to: treasuryCalendarDate,
  searchBy: z.literal([0, 1]),
}).refine(({ from, to }) => toDateString(from) <= toDateString(to), {
  path: ['to'],
  error: 'The end date must be on or after the start date',
});
export type TreasuryYieldPayload = z.infer<typeof TreasuryYieldPayloadSchema>;
