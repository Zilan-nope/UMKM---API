import {
  CalendarDays,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { useApp } from '../context/AppContext';
import { buildUnifiedBusinessSnapshot } from '../lib/analyticsEngine';
import { formatFullRupiah, formatPercent } from '../lib/formatters';
import { exportFinancialReportCsv, exportFinancialReportXlsx } from '../lib/exportUtils';
import { loadPosCashierRows } from '../lib/reportData';
import type { DatasetRow } from '../lib/datasetStorage';

type ReportMode = 'custom' | 'month' | 'year' | 'all';

function localIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getField(row: DatasetRow, aliases: string[]): unknown {
  const fields = new Map(Object.entries(row).map(([key, value]) => [key.toLowerCase().replace(/[\s_-]/g, ''), value]));
  for (const alias of aliases) {
    const value = fields.get(alias.toLowerCase().replace(/[\s_-]/g, ''));
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function getNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  const result = Number(value.replace(/[^\d.-]/g, ''));
  return Number.isFinite(result) ? result : 0;
}

function escapeCsv(value: unknown): string {
  const text = String(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadCsv(fileName: string, rows: DatasetRow[]): void {
  const headers = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const content = [headers.map(escapeCsv).join(';'), ...rows.map((row) => headers.map((header) => escapeCsv(row[header])).join(';'))].join('\r\n');
  const blob = new Blob(['\uFEFF', content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

function safeFilePart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'umkm';
}

export function ReportsPage() {
  const { savedDatasets, businessProfile, setActivePage, isLoadingDatasets } = useApp();
  const today = new Date();
  const [mode, setMode] = useState<ReportMode>('month');
  const [fromDate, setFromDate] = useState(localIsoDate(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [toDate, setToDate] = useState(localIsoDate(today));
  const [selectedMonth, setSelectedMonth] = useState(localIsoDate(today).slice(0, 7));
  const [selectedYear, setSelectedYear] = useState(String(today.getFullYear()));
  const [productFilter, setProductFilter] = useState('all');
  const [cashierRows, setCashierRows] = useState<DatasetRow[]>([]);
  const [isLoadingRows, setIsLoadingRows] = useState(false);
  const [loadedFilterKey, setLoadedFilterKey] = useState('');
  const [error, setError] = useState('');

  const selectedDateRange = useMemo(() => {
    if (mode === 'all') return undefined;
    if (mode === 'custom') return fromDate && toDate ? { start: fromDate, end: toDate } : undefined;
    if (mode === 'month') {
      const [year, month] = selectedMonth.split('-').map(Number);
      if (!year || !month) return undefined;
      return { start: `${selectedMonth}-01`, end: localIsoDate(new Date(year, month, 0)) };
    }
    const year = Number(selectedYear);
    return Number.isFinite(year) && year > 1900
      ? { start: `${year}-01-01`, end: `${year}-12-31` }
      : undefined;
  }, [mode, fromDate, toDate, selectedMonth, selectedYear]);

  const invalidRange = mode === 'custom' && (!fromDate || !toDate || fromDate > toDate);
  const snapshot = useMemo(
    () => buildUnifiedBusinessSnapshot(savedDatasets, invalidRange ? undefined : selectedDateRange),
    [savedDatasets, invalidRange, selectedDateRange]
  );
  const currency = businessProfile.currency || 'IDR';
  const money = (value: number) => formatFullRupiah(value, currency);

  const currentFilterKey = `${selectedDateRange?.start || ''}|${selectedDateRange?.end || ''}|${productFilter}`;
  const rowsLoaded = loadedFilterKey === currentFilterKey;

  const loadCashierData = async () => {
    if (rowsLoaded || isLoadingRows) return;
    setIsLoadingRows(true);
    setError('');
    try {
      const rows = await loadPosCashierRows({
        startDate: selectedDateRange?.start,
        endDate: selectedDateRange?.end,
        productName: productFilter === 'all' ? undefined : productFilter,
      });
      setCashierRows(rows);
      setLoadedFilterKey(currentFilterKey);
      if (rows.length === 0) setError('Tidak ada transaksi kasir untuk periode dan produk yang dipilih.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Data transaksi kasir gagal dibaca.');
    } finally {
      setIsLoadingRows(false);
    }
  };

  const filteredCashierRows = rowsLoaded ? cashierRows : [];

  const productOptions = useMemo(
    () => snapshot.topProducts.map((item) => item.name).sort((a, b) => a.localeCompare(b, 'id')),
    [snapshot.topProducts]
  );

  const reportLabel = mode === 'all'
    ? 'Semua periode'
    : selectedDateRange
      ? `${selectedDateRange.start} s.d. ${selectedDateRange.end}`
      : 'Periode belum valid';

  const exportCashierRows = (format: 'xlsx' | 'csv') => {
    if (!rowsLoaded) return;
    const rows = filteredCashierRows;
    if (rows.length === 0) {
      setError('Tidak ada transaksi kasir pada filter yang dipilih.');
      return;
    }
    const suffix = mode === 'month' ? selectedMonth : mode === 'year' ? selectedYear : mode === 'custom' ? `${fromDate}_${toDate}` : 'semua_periode';
    const baseName = `transaksi_kasir_${safeFilePart(suffix)}${productFilter !== 'all' ? `_${safeFilePart(productFilter)}` : ''}`;
    if (format === 'csv') {
      downloadCsv(`${baseName}.csv`, rows);
      return;
    }
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), 'Transaksi_Kasir');
    XLSX.writeFile(workbook, `${baseName}.xlsx`);
  };

  if (isLoadingDatasets) {
    return <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">Memuat data laporan...</div>;
  }

  if (savedDatasets.length === 0) {
    return (
      <div className="max-w-xl mx-auto mt-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-4">
        <FileText className="w-10 h-10 text-emerald-600 mx-auto" />
        <h2 className="text-lg font-bold">Belum ada data untuk laporan</h2>
        <p className="text-sm text-slate-500">Catat transaksi atau impor file pembukuan terlebih dahulu.</p>
        <button type="button" onClick={() => setActivePage('database')} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold"><Upload size={16} /> Ke Data & Import</button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 p-2.5 text-emerald-700 dark:text-emerald-300"><CalendarDays size={20} /></span>
          <div>
            <h2 className="font-bold text-base">Buat laporan sesuai periode</h2>
            <p className="text-xs text-slate-500 mt-1">Pilih tanggal khusus, bulanan, tahunan, atau seluruh data.</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {([['custom', 'Rentang tanggal'], ['month', 'Bulanan'], ['year', 'Tahunan'], ['all', 'Semua data']] as const).map(([value, label]) => (
            <button key={value} type="button" onClick={() => setMode(value)} className={`px-3.5 py-2 rounded-xl text-xs font-semibold ${mode === value ? 'bg-emerald-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>{label}</button>
          ))}
        </div>

        {mode === 'custom' && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label className="text-xs font-semibold space-y-1">Dari tanggal<input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" /></label><label className="text-xs font-semibold space-y-1">Sampai tanggal<input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" /></label></div>}
        {mode === 'month' && <label className="block max-w-xs text-xs font-semibold">Pilih bulan<input type="month" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" /></label>}
        {mode === 'year' && <label className="block max-w-xs text-xs font-semibold">Pilih tahun<select value={selectedYear} onChange={(e) => setSelectedYear(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">{Array.from({ length: 12 }, (_, i) => today.getFullYear() - i).map((year) => <option key={year} value={year}>{year}</option>)}</select></label>}
        {invalidRange && <p className="text-xs text-rose-600">Rentang tanggal tidak valid. Pastikan tanggal awal tidak melewati tanggal akhir.</p>}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap justify-between items-center gap-2">
          <p className="text-xs text-slate-500">Periode laporan: <strong className="text-slate-700 dark:text-slate-200">{reportLabel}</strong></p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => exportFinancialReportXlsx(businessProfile.name, reportLabel, snapshot, savedDatasets)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"><FileSpreadsheet size={15} /> Ringkasan Excel</button>
            <button type="button" onClick={() => exportFinancialReportCsv(businessProfile.name, reportLabel, currency, snapshot)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"><Download size={15} /> Ringkasan CSV</button>
            <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"><Printer size={15} /> Cetak / PDF</button>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {[
          { label: 'Omzet penjualan', value: snapshot.totalRevenue, color: 'text-slate-900 dark:text-white' },
          { label: 'Laba kotor aktual', value: snapshot.totalGrossProfitActual, color: 'text-emerald-600' },
          { label: 'Pengeluaran kas', value: snapshot.totalExpense, color: 'text-rose-600' },
          { label: 'Arus kas bersih', value: snapshot.netOperatingCashflow, color: snapshot.netOperatingCashflow >= 0 ? 'text-emerald-600' : 'text-rose-600' },
        ].map((metric) => <div key={metric.label} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"><p className="text-xs text-slate-500">{metric.label}</p><p className={`mt-2 text-lg font-extrabold ${metric.color}`}>{money(metric.value)}</p></div>)}
      </section>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex flex-wrap justify-between items-start gap-2"><div><h3 className="font-bold text-sm">Ringkasan keuangan</h3><p className="text-xs text-slate-500 mt-1">{businessProfile.name} · {snapshot.totalTransactions.toLocaleString('id-ID')} transaksi · Margin kotor {formatPercent(snapshot.grossMarginPercent)}</p></div><span className="text-xs text-slate-500">{reportLabel}</span></div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
          <div className="py-2.5 flex justify-between gap-3"><span>Pemasukan lain</span><strong>{money(snapshot.otherIncome)}</strong></div>
          <div className="py-2.5 flex justify-between gap-3"><span>HPP aktual</span><strong>{money(snapshot.totalActualHpp)}</strong></div>
          <div className="py-2.5 flex justify-between gap-3"><span>Jumlah produk / SKU</span><strong>{snapshot.totalProductSku.toLocaleString('id-ID')}</strong></div>
          <div className="py-2.5 flex justify-between gap-3"><span>Total unit stok</span><strong>{snapshot.totalStockUnits.toLocaleString('id-ID')}</strong></div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div><h3 className="font-bold text-sm">Performa produk</h3><p className="text-xs text-slate-500 mt-1">Pilih produk untuk melihat transaksi kasir produk tersebut pada periode yang dipilih.</p></div>
        <label className="block max-w-md text-xs font-semibold">Filter produk<select value={productFilter} onChange={(e) => setProductFilter(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"><option value="all">Semua produk</option>{productOptions.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
        {productFilter !== 'all' && rowsLoaded && <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-sm">{filteredCashierRows.length.toLocaleString('id-ID')} baris transaksi ditemukan untuk <strong>{productFilter}</strong>, dengan total penjualan <strong>{money(filteredCashierRows.reduce((sum, row) => sum + getNumber(getField(row, ['Total', 'Subtotal', 'Jumlah'])) , 0))}</strong>.</div>}
        <div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => void loadCashierData()} disabled={isLoadingRows} className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold disabled:opacity-50">{isLoadingRows ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />} {rowsLoaded ? 'Data sesuai filter dimuat' : 'Muat data sesuai filter'}</button><span className="text-xs text-slate-500">{rowsLoaded ? `${cashierRows.length.toLocaleString('id-ID')} baris cocok` : 'Filter tanggal dan produk diterapkan saat membaca blok data.'}</span></div>
        {error && <p className="text-xs text-rose-600">{error}</p>}
        {rowsLoaded && <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800"><button type="button" onClick={() => void exportCashierRows('xlsx')} disabled={filteredCashierRows.length === 0} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold disabled:opacity-40"><FileSpreadsheet size={15} /> Unduh Excel ({filteredCashierRows.length.toLocaleString('id-ID')})</button><button type="button" onClick={() => void exportCashierRows('csv')} disabled={filteredCashierRows.length === 0} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-40"><Download size={15} /> Unduh CSV</button></div>}
        {rowsLoaded && filteredCashierRows.length > 0 && <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800"><table className="w-full text-xs text-left"><thead className="bg-slate-50 dark:bg-slate-800"><tr><th className="p-3">Tanggal</th><th className="p-3">No. transaksi</th><th className="p-3">Produk</th><th className="p-3 text-right">Qty</th><th className="p-3 text-right">Total</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{filteredCashierRows.slice(-20).reverse().map((row, index) => <tr key={`${String(getField(row, ['No_Transaksi']))}-${index}`}><td className="p-3">{String(getField(row, ['Tanggal']) ?? '-')}</td><td className="p-3">{String(getField(row, ['No_Transaksi']) ?? '-')}</td><td className="p-3">{String(getField(row, ['Nama_Produk', 'Nama_Barang']) ?? '-')}</td><td className="p-3 text-right">{getNumber(getField(row, ['Qty', 'Jumlah']))}</td><td className="p-3 text-right font-semibold">{money(getNumber(getField(row, ['Total', 'Subtotal'])))}</td></tr>)}</tbody></table></div>}
        {rowsLoaded && filteredCashierRows.length === 0 && <p className="text-xs text-slate-500">Tidak ada transaksi kasir yang sesuai dengan filter.</p>}
      </section>

      <p className="text-[11px] text-slate-500 flex items-start gap-2"><FileText size={14} className="shrink-0 mt-0.5" /> Ekspor kasir mengambil seluruh data transaksi POS dari IndexedDB, bukan hanya sampel tampilan. Saat ini aplikasi belum menyimpan nama/ID kasir pada setiap transaksi.</p>
    </div>
  );
}
