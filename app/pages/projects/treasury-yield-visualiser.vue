<template>
  <div>
    <AppLoadingIndicator :is-loading="statusChart === 'pending' && !errorChart" />

    <AppError
      :has-error="statusChart === 'error' || hasChartRenderError"
      :error="errorChart"
      :status="statusChart"
      @try-again="loadChart" />

    <template v-if="chart">
      <Comark
        v-if="overview?.data?.[0]?.description?.trim()"
        :markdown="overview.data[0].description"
        class="text-md line-clamp-5 text-pretty whitespace-pre-line prose dark:prose-invert text-muted prose-a:no-underline" />

      <div class="mt-4 sm:mt-8 flex flex-wrap [&>*]:py-2 [&>*]:px-2 md:[&>*]:px-4 sm:divide-x-1 sm:divide-dotted sm:divide-[var(--ui-border-muted)] border-y-1 border-dotted border-muted">
        <UFormField :label="TEXTS.Mode">
          <div class="flex items-center gap-2">
            <span
              class="text-sm text-default transition-opacity"
              :class="[{ 'opacity-40': isSpread }]">
              {{ TEXTS.Standard }}
            </span>
            <USwitch
              v-model="isSpread"
              size="sm"
              :ui="{ base: 'data-[state=unchecked]:bg-slate-300 data-[state=checked]:bg-slate-300' }" />
            <UTooltip
              :text="TEXTS.SeeYieldCurveInversion"
              :delay-duration="200">
              <span
                class="flex items-center text-sm text-default transition-opacity"
                :class="[{ 'opacity-40': !isSpread }]">
                {{ TEXTS.Spread }}
              </span>
            </UTooltip>
          </div>
        </UFormField>
        <UFormField
          v-if="!isSpread"
          :label="TEXTS.Standard"
          required>
          <UCheckboxGroup
            v-model="termCheckboxes"
            required
            orientation="horizontal"
            icon="material-symbols:check-small"
            :disabled="statusChart === 'pending'"
            :items="termItems"
            :ui="{ indicator: 'bg-transparent text-default' }">
            <template #label="{ item }">
              <span :class="['transition-opacity', { 'opacity-40': !termCheckboxes.includes(item.value) }]">
                {{ item.label }}
              </span>
            </template>
          </UCheckboxGroup>
        </UFormField>
        <UFormField
          v-else
          :label="TEXTS.Spread"
          required>
          <UCheckboxGroup
            v-model="spreadCheckboxes"
            required
            orientation="horizontal"
            icon="material-symbols:check-small"
            :disabled="statusChart === 'pending'"
            :items="spreadItems"
            :ui="{ indicator: 'bg-transparent text-default', fieldset: 'max-w-72' }">
            <template #label="{ item }">
              <span :class="['transition-opacity', { 'opacity-40': !spreadCheckboxes.includes(item.value) }]">
                {{ item.label }}
              </span>
            </template>
          </UCheckboxGroup>
        </UFormField>
        <div class="sm:ml-auto flex gap-2 items-center">
          <div>
            <UPopover
              :ui="{ content: 'overflow-clip ring-0' }"
              :content="{ align: 'end' }"
              @update:open="onUpdateOpen">
              <UButton
                :label="pickerLabel"
                :aria-label="$t('SelectItem', { item: tabIndex == '0' ? $t('year') : $t('month') })"
                :loading="statusChart === 'pending'"
                color="neutral"
                variant="outline"
                size="lg"
                icon="material-symbols:date-range"
                loading-icon="material-symbols:app-badging-outline" />

              <template #content>
                <UTabs
                  v-model="tabIndex"
                  class="p-2"
                  :items="tabItems">
                  <template #year>
                    <YearPicker
                      v-model="picker"
                      range
                      :is-year-disabled="disabledYears" />
                  </template>

                  <template #month>
                    <MonthPicker
                      v-model="picker"
                      range
                      :is-month-disabled="disabledMonths" />
                  </template>
                </UTabs>
              </template>
            </UPopover>
          </div>
        </div>
      </div>

      <template v-if="statusChart === 'success' && !hasChartRenderError">
        <ChartErrorBoundary
          v-if="lastPlottedDate"
          @error="hasChartRenderError = true">
          <p class="mt-4 text-sm text-muted">
            {{ $t('DataThrough', { date: formatChartDate(lastPlottedDate) }) }}
          </p>
          <LineChart
            class="mt-4"
            :data="chartDataComputed"
            :categories="categories"
            :height="500"
            :x-num-ticks="4"
            :y-num-ticks="4"
            :x-tick-line="true"
            :y-tick-line="true"
            x-domain-line
            y-domain-line
            :legend-position="LegendPosition.Top"
            :x-formatter="xFormatter"
            :tooltip-title-formatter="row => formatChartDate(row?.date)"
            y-label="%" />
        </ChartErrorBoundary>
        <p
          v-else
          class="mt-4 text-muted"
          role="status">
          {{ TEXTS.NoData }}
        </p>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import { Cloudinary } from '@cloudinary/url-gen';
import { CalendarDate, getLocalTimeZone } from '@internationalized/date';
import type { TabsItem } from '@nuxt/ui';
import type { ProjectItemData, ProjectItemPageMeta, ProjectSlugID } from '~~/schema-types/shared';
import type {
  TreasuryChartRowData,
  TreasuryYieldPayload,
} from '~~/schema-types/treasury-yield-visualiser';
import { TreasuryChartRowDataSchema } from '~~/schema-types/treasury-yield-visualiser';

const SLUG_ID: ProjectSlugID = 'treasury-yield-visualiser';

definePageMeta({
  layout: 'project-item',
  slugId: SLUG_ID,
  slugLabel: 'TreasuryYieldVisualiser',
} satisfies ProjectItemPageMeta);

const { t: $t, locale, localeProperties } = useI18n();
const { TEXTS } = useNonReactiveTranslation();
const config = useRuntimeConfig();
const route = useRoute();
const toast = useToast();

const cloudinary = new Cloudinary({
  cloud: {
    cloudName: config.public.cloudinaryCloudName,
  },
  url: {
    analytics: false,
  },
});

const EARLIEST_RECORD = {
  year: 1990,
  month: 1,
  day: 2,
};

const isSpread = ref(false);
const termCheckboxes = ref(['3mth', '2yr', '10yr']);
const spreadCheckboxes = ref(['2yr3mth', '10yr3mth', '10yr2yr']);

const date = new Date();
const currentDate = ref(new CalendarDate(
  date.getUTCFullYear(),
  date.getUTCMonth() + 1, // adheres to CalendarDate format .i.e, Jan=1
  date.getUTCDate()),
);

const picker = shallowRef({
  start: currentDate.value.copy().subtract({ years: 1 }),
  end: currentDate.value.copy(),
});

const tabIndex = ref('0'); // default to 'Year', string by default
const searchBy = computed(() => tabIndex.value === '0' ? 0 : 1);
const tabItems = computed<TabsItem[]>(() => [
  {
    label: TEXTS.Year,
    slot: 'year',
  },
  {
    label: TEXTS.Month,
    slot: 'month',
  },
]);

const {
  status: statusChart,
  refresh,
  data: chart,
  error: errorChart,
} = useLazyFetch<TreasuryChartRowData[]>(
  '/api/treasury-yield-scraper',
  {
    method: 'POST',
    key: locale,
    watch: false,
    server: false,
    immediate: false,
    onRequest: ({ options }) => {
      if (picker.value.start && picker.value.end) {
        options.body = {
          searchBy: searchBy.value,
          from: {
            year: picker.value.start.year,
            month: picker.value.start.month,
            day: picker.value.start.day,
          },
          to: {
            year: picker.value.end.year,
            month: picker.value.end.month,
            day: picker.value.end.day,
          },
        } satisfies TreasuryYieldPayload;
      }
    },
    onResponse: ({ response }) => {
      if (response.ok) {
        const result = TreasuryChartRowDataSchema.array().safeParse(response._data);
        if (!result.success) {
          throw createError({ statusCode: 502, message: $t('UnexpectedErrorOccurred') });
        }
        response._data = result.data;
      }
    },
  },
);

const ChartErrorBoundary = defineComponent({
  emits: ['error'],
  setup: (_, { emit, slots }) => {
    onErrorCaptured(() => {
      emit('error');
      return false;
    });
    return () => slots.default?.();
  },
});

const hasChartRenderError = ref(false);

const {
  // non-crucial data
  data: overview,
} = await useFetch<ProjectItemData>(
  `/api/projects/${SLUG_ID}`,
  {
    method: 'GET',
    key: route.path,
    query: {
      locale: locale.value,
    },
  },
);

const ogSocialImage = computed(() => {
  const image = overview.value?.data?.[0]?.ogSocialImage;

  if (!image) {
    return undefined;
  }

  return {
    url: cloudinary.image(image.publicId).toURL(),
    alt: image.alt ?? undefined,
    width: image.width ?? undefined,
    height: image.height ?? undefined,
  };
});

useSeoMeta({
  title: () => `${TEXTS.TreasuryYieldVisualiser} - ${TEXTS.Projects} | duetocodes`,
  description: () => stripMarkdownLinks(overview.value?.data?.[0]?.description || ''),
  ogSiteName: () => `${TEXTS.TreasuryYieldVisualiser} - ${TEXTS.Projects} | duetocodes`,
  ogTitle: () => `${TEXTS.TreasuryYieldVisualiser} - ${TEXTS.Projects} | duetocodes`,
  ogDescription: () => stripMarkdownLinks(overview.value?.data?.[0]?.description || ''),
  ogImage: () => ogSocialImage.value,
  ogType: 'website',
  twitterTitle: () => `${TEXTS.TreasuryYieldVisualiser} - ${TEXTS.Projects} | duetocodes`,
  twitterDescription: () => stripMarkdownLinks(overview.value?.data?.[0]?.description || ''),
  twitterCard: 'summary_large_image',
  twitterImage: () => ogSocialImage.value,
});

const termItems = computed(() => [
  {
    label: `3${TEXTS.month}`,
    value: '3mth',
    disabled: termCheckboxes.value.find(item => item === '3mth') && termCheckboxes.value.length === 1,
  },
  {
    label: `2${TEXTS.year}`,
    value: '2yr',
    disabled: termCheckboxes.value.find(item => item === '2yr') && termCheckboxes.value.length === 1,
  },
  {
    label: `10${TEXTS.year}`,
    value: '10yr',
    disabled: termCheckboxes.value.find(item => item === '10yr') && termCheckboxes.value.length === 1,
  },
]);

const spreadItems = computed(() => [
  {
    label: `2${TEXTS.year}-3${TEXTS.month}`,
    value: '2yr3mth',
    disabled: spreadCheckboxes.value.find(item => item === '2yr3mth') && spreadCheckboxes.value.length === 1,
  },
  {
    label: `10${TEXTS.year}-3${TEXTS.month}`,
    value: '10yr3mth',
    disabled: spreadCheckboxes.value.find(item => item === '10yr3mth') && spreadCheckboxes.value.length === 1,
  },
  {
    label: `10${TEXTS.year}-2${TEXTS.year}`,
    value: '10yr2yr',
    disabled: spreadCheckboxes.value.find(item => item === '10yr2yr') && spreadCheckboxes.value.length === 1,
  },
]);

const categories = computed(() => {
  const obj: Record<string, globalThis.BulletLegendItemInterface> = {};

  if (isSpread.value) {
    if (spreadCheckboxes.value.includes('2yr3mth')) {
      obj['2yr3mth'] = {
        name: `2${TEXTS.year}-3${TEXTS.month}`,
        color: '#17becf',
      };
    }
    if (spreadCheckboxes.value.includes('10yr3mth')) {
      obj['10yr3mth'] = {
        name: `10${TEXTS.year}-3${TEXTS.month}`,
        color: '#bcbd22',
      };
    }
    if (spreadCheckboxes.value.includes('10yr2yr')) {
      obj['10yr2yr'] = {
        name: `10${TEXTS.year}-2${TEXTS.year}`,
        color: '#7f7f7f',
      };
    }
  }
  else {
    if (termCheckboxes.value.includes('3mth')) {
      obj['3mth'] = {
        name: `3${TEXTS.month}`,
        color: '#1f77b4',
      };
    }
    if (termCheckboxes.value.includes('2yr')) {
      obj['2yr'] = {
        name: `2${TEXTS.year}`,
        color: '#2ca02c',
      };
    }
    if (termCheckboxes.value.includes('10yr')) {
      obj['10yr'] = {
        name: `10${TEXTS.year}`,
        color: '#ff7f0e',
      };
    }
  }
  return obj;
});

const spread = (longYield: number | null, shortYield: number | null) => {
  if (longYield === null || shortYield === null) return undefined;
  return Number((longYield - shortYield).toFixed(2));
};

const getTreasuryChartRows = (rows: TreasuryChartRowData[], showSpreads: boolean) => {
  return rows.map(row => showSpreads
    ? {
        'date': row.date,
        '2yr3mth': spread(row['2yr'], row['3mth']),
        '10yr3mth': spread(row['10yr'], row['3mth']),
        '10yr2yr': spread(row['10yr'], row['2yr']),
      }
    : {
        'date': row.date,
        '3mth': row['3mth'] ?? undefined,
        '2yr': row['2yr'] ?? undefined,
        '10yr': row['10yr'] ?? undefined,
      });
};

const chartDataComputed = computed(() => getTreasuryChartRows(chart.value ?? [], isSpread.value));
const lastPlottedDate = computed(() =>
  chartDataComputed.value.findLast(row => Object.entries(row).some(
    ([series, value]) => typeof value === 'number' && Object.hasOwn(categories.value, series),
  ))?.date,
);

const pickerLabel = computed((): string => {
  let from = '';
  let to = '';

  switch (tabIndex.value) {
    case '0': {
      from = picker.value.start ? picker.value.start.year.toString() : '';
      to = picker.value.end ? picker.value.end.year.toString() : '';
      break;
    }
    case '1': {
      const dateLocale = localeProperties.value.dateLocale as string;

      if (picker.value.start) {
        const jsDateStart = picker.value.start.toDate(getLocalTimeZone());
        const mmm = jsDateStart.toLocaleString(dateLocale, { month: 'short' });
        from = `${mmm} ${picker.value.start.year}`;
      }
      if (picker.value.end) {
        const jsDateEnd = picker.value.end.toDate(getLocalTimeZone());
        const mmm = jsDateEnd.toLocaleString(dateLocale, { month: 'short' });
        to = `${mmm} ${picker.value.end.year}`;
      }
      break;
    }
    default: break;
  }

  return `${from || TEXTS.Start} - ${to || TEXTS.End}`;
});

const disabledYears = (cal: CalendarDate) => {
  if (cal.year < EARLIEST_RECORD.year || cal.year > currentDate.value.year) return true;
  return false;
};
const disabledMonths = (cal: CalendarDate) => {
  if (cal.year < EARLIEST_RECORD.year || cal.year > currentDate.value.year) return true;
  if (cal.year === currentDate.value.year && cal.month > currentDate.value.month) return true;
  return false;
};

const selectionKey = computed(() => {
  const { start, end } = picker.value;
  return searchBy.value === 0
    ? `year:${start?.year}:${end?.year}`
    : `month:${start?.year}-${start?.month}:${end?.year}-${end?.month}`;
});
let lastRequestedSelection = '';
let chartRequestId = 0;
let rangeWarningToastId: string | number | undefined;

const createTreasuryRangeWarning = () => {
  let previousRange: string | undefined;
  let warned = false;

  return (range: string, rows: TreasuryChartRowData[]) => {
    if (range !== previousRange) {
      previousRange = range;
      warned = false;
    }
    if (warned || !rows.some(row =>
      row['3mth'] === null || row['2yr'] === null || row['10yr'] === null,
    )) return false;

    warned = true;
    return true;
  };
};

const shouldWarnForRange = createTreasuryRangeWarning();

const loadChart = async () => {
  const range = selectionKey.value;
  const requestId = ++chartRequestId;
  if (range !== lastRequestedSelection && rangeWarningToastId !== undefined) {
    toast.remove(rangeWarningToastId);
    rangeWarningToastId = undefined;
  }
  lastRequestedSelection = range;
  hasChartRenderError.value = false;
  await refresh();
  await nextTick();

  if (requestId !== chartRequestId || statusChart.value !== 'success' || !chart.value) return;

  if (!hasChartRenderError.value && shouldWarnForRange(range, chart.value)) {
    rangeWarningToastId = toast.add({
      title: $t('TreasuryChartData'),
      description: $t('TreasuryChartDataMayBeMissing'),
      color: 'warning',
      icon: 'material-symbols:warning-outline-rounded',
      ui: { icon: 'text-orange-600 dark:text-orange-400' },
      progress: { ui: { indicator: 'bg-orange-500' } },
    }).id;
  }
};

const onUpdateOpen = (isOpen: boolean) => {
  if (!isOpen && picker.value.start && picker.value.end && lastRequestedSelection !== selectionKey.value) {
    loadChart();
  }
};

const dateFormatter = computed(() => new Intl.DateTimeFormat((localeProperties.value.dateLocale || 'en-GB') as string, {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
}));
const formatChartDate = (date?: string) => date ? dateFormatter.value.format(new Date(date)) : '--';
const xFormatter = (index: number) => formatChartDate(chart.value?.[index]?.date);

onMounted(loadChart);
onUnmounted(() => {
  chartRequestId++;
  if (rangeWarningToastId !== undefined) toast.remove(rangeWarningToastId);
});
</script>
