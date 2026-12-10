import {
  computeDatasetRollup,
  type ProductRollupBucket,
  type SavedDataset,
} from './datasetStorage';
import { buildTimeAnalytics } from './timeAnalytics';

export interface TopProductMetric {
  name: string;
  category: string;
  qtySold: number;
  revenue: number;
  hpp: number;
  grossProfit: number;
  hasActualHpp: boolean;
}

export interface LowStockMetric {
  name: string;
  stock: number;
  minStock: number;
}

export interface BreakdownMetric {
  label: string;
  count: number;
  revenue: number;
  sharePercent: number;
}

export interface ReportDateRange {
  start: string;
  end: string;
}

export interface DailyTrendMetric {
  date: string;
  transactions: number;
  revenue: number;
  expense: number;
  grossProfit: number;
}

export interface UnifiedBusinessSnapshot {
  totalTransactions: number;
  totalRevenue: number;
  otherIncome: number;
  totalActualHpp: number;
  totalGrossProfitActual: number;
  grossMarginPercent: number;
  totalExpense: number;
  monthlyPayroll: number;
  netOperatingCashflow: number;
  totalProductSku: number;
  totalStockUnits: number;
  inventoryAssetValue: number;
  averageOrderValue: number;
  activeDaysCount: number;
  averageDailyRevenue: number;
  dateRange: ReportDateRange | null;
  dailyTrend: DailyTrendMetric[];
  productsWithoutHppCount: number;
  revenueWithoutHpp: number;
  topProducts: TopProductMetric[];
  lowStockItems: LowStockMetric[];
  paymentBreakdown: BreakdownMetric[];
  categoryBreakdown: BreakdownMetric[];
}

/**
 * Build one financial snapshot from the stored dataset rollups.
 * When a date range is supplied, financial totals use the daily rollups
 * produced by timeAnalytics. Product/inventory master summaries remain
 * all-time because the lightweight dataset metadata stores product rollups
 * globally rather than per day.
 */
export function buildUnifiedBusinessSnapshot(
  datasets: SavedDataset[],
  dateRange?: ReportDateRange
): UnifiedBusinessSnapshot {
  let allTransactions = 0;
  let allRevenue = 0;
  let allOtherIncome = 0;
  let allActualHpp = 0;
  let allExpense = 0;
  let monthlyPayroll = 0;
  let totalProductSku = 0;
  let totalStockUnits = 0;
  let inventoryAssetValue = 0;

  const activeDaysSet = new Set<string>();
  const mergedProducts = new Map<string, ProductRollupBucket>();
  const mergedPayments = new Map<string, { count: number; revenue: number }>();
  const mergedCategories = new Map<string, { count: number; revenue: number }>();
  const lowStockItems: LowStockMetric[] = [];

  for (const ds of datasets) {
    const rollup = ds.rollup ?? computeDatasetRollup(ds.category || 'penjualan', ds.rows || []);

    allTransactions += rollup.transactions;
    allRevenue += rollup.revenue;
    allOtherIncome += rollup.otherIncome;
    allActualHpp += rollup.actualHpp;
    allExpense += rollup.expense;
    monthlyPayroll += rollup.monthlyPayroll;
    totalProductSku += rollup.productSku;
    totalStockUnits += rollup.stockUnits;
    inventoryAssetValue += rollup.inventoryAssetValue;

    for (const dayKey of Object.keys(rollup.dailyStats || {})) {
      activeDaysSet.add(dayKey);
    }

    for (const product of Object.values(rollup.productSales || {})) {
      const previous = mergedProducts.get(product.name) || {
        name: product.name,
        category: product.category,
        qtySold: 0,
        revenue: 0,
        grossProfit: 0,
        hasActualHpp: false,
      };
      previous.qtySold += product.qtySold;
      previous.revenue += product.revenue;
      previous.grossProfit += product.grossProfit;
      if (product.hasActualHpp) previous.hasActualHpp = true;
      mergedProducts.set(product.name, previous);
    }

    for (const [paymentKey, stats] of Object.entries(rollup.paymentBreakdown || {})) {
      const previous = mergedPayments.get(paymentKey) || { count: 0, revenue: 0 };
      previous.count += stats.count;
      previous.revenue += stats.revenue;
      mergedPayments.set(paymentKey, previous);
    }

    for (const [categoryKey, stats] of Object.entries(rollup.categoryBreakdown || {})) {
      const previous = mergedCategories.get(categoryKey) || { count: 0, revenue: 0 };
      previous.count += stats.count;
      previous.revenue += stats.revenue;
      mergedCategories.set(categoryKey, previous);
    }

    for (const item of rollup.lowStockItems || []) {
      lowStockItems.push(item);
    }
  }

  const allTimeAnalytics = buildTimeAnalytics(datasets);
  const selectedAnalytics = dateRange
    ? buildTimeAnalytics(datasets, dateRange.start, dateRange.end)
    : allTimeAnalytics;

  // A date filter is meaningful only when the stored dataset contains dates.
  // If no date could be parsed at all, keep the rollup totals rather than
  // silently showing zero for otherwise valid undated records.
  const canFilterByDate = Boolean(dateRange && allTimeAnalytics.dailyList.length > 0);
  const totalTransactions = canFilterByDate
    ? selectedAnalytics.totals.transactions
    : allTransactions;
  const totalRevenue = canFilterByDate ? selectedAnalytics.totals.revenue : allRevenue;
  const otherIncome = canFilterByDate ? selectedAnalytics.totals.otherIncome : allOtherIncome;
  const totalActualHpp = canFilterByDate
    ? selectedAnalytics.totals.revenue - selectedAnalytics.totals.grossProfit
    : allActualHpp;
  const totalExpense = canFilterByDate ? selectedAnalytics.totals.expense : allExpense;
  const totalGrossProfitActual = totalRevenue - totalActualHpp;
  const grossMarginPercent = totalRevenue > 0
    ? (totalGrossProfitActual / totalRevenue) * 100
    : 0;
  const netOperatingCashflow = totalRevenue + otherIncome - totalExpense;
  const averageOrderValue = totalTransactions > 0 ? totalRevenue / totalTransactions : 0;
  const activeDaysCount = canFilterByDate
    ? selectedAnalytics.dailyList.length
    : activeDaysSet.size;
  const averageDailyRevenue = activeDaysCount > 0 ? totalRevenue / activeDaysCount : 0;

  const topProducts: TopProductMetric[] = Array.from(mergedProducts.values())
    .map((product) => ({
      ...product,
      hpp: product.revenue - product.grossProfit,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const productsWithoutHpp = topProducts.filter((product) => !product.hasActualHpp);
  const productsWithoutHppCount = productsWithoutHpp.length;
  const revenueWithoutHpp = productsWithoutHpp.reduce(
    (total, product) => total + product.revenue,
    0
  );

  const paymentBreakdown: BreakdownMetric[] = Array.from(mergedPayments.entries())
    .map(([label, stats]) => ({
      label,
      count: stats.count,
      revenue: stats.revenue,
      sharePercent: totalRevenue > 0 ? (stats.revenue / totalRevenue) * 100 : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const categoryBreakdown: BreakdownMetric[] = Array.from(mergedCategories.entries())
    .map(([label, stats]) => ({
      label,
      count: stats.count,
      revenue: stats.revenue,
      sharePercent: totalRevenue > 0 ? (stats.revenue / totalRevenue) * 100 : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const trendSource = canFilterByDate ? selectedAnalytics.dailyList : allTimeAnalytics.dailyList;
  const dailyTrend: DailyTrendMetric[] = trendSource.map((day) => ({
    date: day.dateIso,
    transactions: day.transactions,
    revenue: day.revenue,
    expense: day.expense,
    grossProfit: day.grossProfit,
  }));
  const dateRangeResult = dailyTrend.length > 0
    ? { start: dailyTrend[0].date, end: dailyTrend[dailyTrend.length - 1].date }
    : null;

  return {
    totalTransactions,
    totalRevenue,
    otherIncome,
    totalActualHpp,
    totalGrossProfitActual,
    grossMarginPercent,
    totalExpense,
    monthlyPayroll,
    netOperatingCashflow,
    totalProductSku,
    totalStockUnits,
    inventoryAssetValue,
    averageOrderValue,
    activeDaysCount,
    averageDailyRevenue,
    dateRange: dateRangeResult,
    dailyTrend,
    productsWithoutHppCount,
    revenueWithoutHpp,
    topProducts,
    lowStockItems,
    paymentBreakdown,
    categoryBreakdown,
  };
}