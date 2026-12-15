import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  FileSpreadsheet,
  FileUp,
  Loader2,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import Papa from 'papaparse';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import * as XLSX from 'xlsx';
import { useApp } from '../context/AppContext';
import {
  appendSingleRowToCategory,
  queryCategoryPageRows,
  type DatasetCategory,
  type DatasetRow,
} from '../lib/datasetStorage';

const MAX_UPLOAD_ROWS = 500000;
const PAGE_SIZE = 25;
const CATEGORY_TABS: { id: DatasetCategory; label: string }[] = [
  { id: 'produk', label: 'Produk & Stok' },
  { id: 'penjualan', label: 'Penjualan' },
  { id: 'keuangan', label: 'Pembelian & Kas' },
  { id: 'karyawan', label: 'Karyawan' },
];

type QueueStatus = 'Menunggu' | 'Membaca' | 'Menyimpan' | 'Selesai' | 'Gagal';
interface QueueFile { id: string; name: string; status: QueueStatus; detail?: string; }

function detectCategoryFromHeaders(headers: string[]): DatasetCategory {
  const joined = headers.join(' ').toLowerCase().replace(/[\s_-]/g, '');
  if (['gaji', 'jabatan', 'karyawan', 'namakaryawan'].some((word) => joined.includes(word))) return 'karyawan';
  if (['nominal', 'keperluan', 'supplier', 'pengeluaran', 'pemasukan'].some((word) => joined.includes(word))) return 'keuangan';
  if (joined.includes('stok') && !joined.includes('tanggal') && !joined.includes('qtyterjual')) return 'produk';
  return 'penjualan';
}

async function parseUploadFile(file: File): Promise<{ rows: DatasetRow[]; category: DatasetCategory }> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  let rows: DatasetRow[] = [];
  if (ext === 'csv') {
    rows = await new Promise<DatasetRow[]>((resolve, reject) => {
      Papa.parse<DatasetRow>(file, {
        header: true,
        skipEmptyLines: true,
        dynamicTyping: true,
        complete: (result) => resolve(result.data || []),
        error: reject,
      });
    });
  } else if (ext === 'json') {
    const parsed = JSON.parse(await file.text()) as unknown;
    if (Array.isArray(parsed)) rows = parsed as DatasetRow[];
    else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { rows?: unknown }).rows)) {
      rows = (parsed as { rows: DatasetRow[] }).rows;
    }
  } else if (ext === 'xlsx' || ext === 'xls') {
    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    if (firstSheet) rows = XLSX.utils.sheet_to_json<DatasetRow>(firstSheet, { defval: '' });
  } else {
    throw new Error('Format file belum didukung. Gunakan CSV, XLSX, XLS, atau JSON.');
  }

  const validRows = rows.slice(0, MAX_UPLOAD_ROWS).filter((row) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
    const values = Object.values(row);
    if (values.length === 0 || values.every((value) => value === '' || value === null || value === undefined)) return false;
    const firstValue = String(values[0] ?? '').trim().toUpperCase();
    return firstValue !== 'TOTAL' && firstValue !== 'GRAND TOTAL';
  });
  const headers = validRows.length ? Object.keys(validRows[0]) : [];
  return { rows: validRows, category: detectCategoryFromHeaders(headers) };
}

export function DatabasePage() {
  const { savedDatasets, upsertDataset, removeDataset, refreshDatasets } = useApp();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [queue, setQueue] = useState<QueueFile[]>([]);
  const [isProcessingFiles, setIsProcessingFiles] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [saveProgress, setSaveProgress] = useState(0);
  const [statusBanner, setStatusBanner] = useState('');
  const [activeTab, setActiveTab] = useState<DatasetCategory>('penjualan');
  const [page, setPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [pageRows, setPageRows] = useState<DatasetRow[]>([]);
  const [totalMatchedRows, setTotalMatchedRows] = useState(0);
  const [isLoadingPage, setIsLoadingPage] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [showManualForm, setShowManualForm] = useState(false);
  const [mDate, setMDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [mName, setMName] = useState('');
  const [mQty, setMQty] = useState('1');
  const [mPrice, setMPrice] = useState('');
  const [mCost, setMCost] = useState('');
  const [mType, setMType] = useState<'Pengeluaran' | 'Pemasukan'>('Pengeluaran');

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    savedDatasets.forEach((dataset) => {
      counts[dataset.category] = (counts[dataset.category] || 0) + (dataset.rowCount || dataset.rows.length);
    });
    return counts;
  }, [savedDatasets]);

  useEffect(() => {
    let active = true;
    setIsLoadingPage(true);
    queryCategoryPageRows({ category: activeTab, page, pageSize: PAGE_SIZE, searchQuery })
      .then((result) => {
        if (!active) return;
        setPageRows(result.rows);
        setTotalMatchedRows(result.totalMatched);
      })
      .catch(() => {
        if (active) { setPageRows([]); setTotalMatchedRows(0); }
      })
      .finally(() => { if (active) setIsLoadingPage(false); });
    return () => { active = false; };
  }, [activeTab, page, searchQuery, savedDatasets, refreshTrigger]);

  const updateQueueItem = (id: string, patch: Partial<QueueFile>) => {
    setQueue((previous) => previous.map((item) => item.id === id ? { ...item, ...patch } : item));
  };

  const processFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((file) => /\.(csv|xlsx|xls|json)$/i.test(file.name));
    if (!files.length || isProcessingFiles) return;
    const entries = files.map((file, index) => ({ id: `${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`, file }));
    const initialQueue: QueueFile[] = entries.map(({ id, file }) => ({ id, name: file.name, status: 'Menunggu' }));
    setQueue(initialQueue);
    setIsProcessingFiles(true);
    setStatusBanner('');
    let successCount = 0;
    let failedCount = 0;

    for (const { id, file } of entries) {
      try {
        updateQueueItem(id, { status: 'Membaca', detail: 'Membaca isi file...' });
        const parsed = await parseUploadFile(file);
        if (parsed.rows.length === 0) throw new Error('Tidak ada baris data yang bisa diimpor.');
        updateQueueItem(id, { status: 'Menyimpan', detail: `${parsed.rows.length.toLocaleString('id-ID')} baris · ${parsed.category}` });
        await upsertDataset({
          id: `import_${Date.now()}_${id}`,
          name: file.name,
          category: parsed.category,
          rows: parsed.rows,
          createdAt: new Date().toISOString(),
        }, setSaveProgress);
        updateQueueItem(id, { status: 'Selesai', detail: `${parsed.rows.length.toLocaleString('id-ID')} baris · ${parsed.category}` });
        successCount += 1;
      } catch (error) {
        updateQueueItem(id, { status: 'Gagal', detail: error instanceof Error ? error.message : 'Gagal memproses file.' });
        failedCount += 1;
      }
      setSaveProgress(0);
    }

    await refreshDatasets();
    setRefreshTrigger((value) => value + 1);
    setStatusBanner(`${successCount} file berhasil diimpor${failedCount ? `, ${failedCount} file gagal` : ''}. Data tersimpan di perangkat ini.`);
    setIsProcessingFiles(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files?.length) void processFiles(event.target.files);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (event.dataTransfer.files.length) void processFiles(event.dataTransfer.files);
  };

  const handleManualSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!mName.trim()) return;
    let row: DatasetRow;
    if (activeTab === 'penjualan') {
      const qty = Math.max(1, Number(mQty) || 1);
      const price = Number(mPrice) || 0;
      row = { Tanggal: mDate, Nama_Produk: mName.trim(), Kategori: 'Manual', Qty: qty, Harga_Satuan: price, Harga_Modal: Number(mCost) || 0, Total: qty * price };
    } else if (activeTab === 'produk') {
      row = { Nama_Produk: mName.trim(), Kategori: 'Umum', Stok: Number(mQty) || 0, Stok_Minimum: 5, Harga_Modal: Number(mCost) || 0, Harga_Jual: Number(mPrice) || 0 };
    } else if (activeTab === 'keuangan') {
      row = { Tanggal: mDate, Keterangan: mName.trim(), Jenis: mType, Nominal: Number(mPrice) || 0 };
    } else {
      row = { Nama_Karyawan: mName.trim(), Jabatan: 'Staf', Gaji: Number(mPrice) || 0 };
    }
    try {
      await appendSingleRowToCategory(activeTab, row);
      await refreshDatasets();
      setMName(''); setMPrice(''); setMCost(''); setShowManualForm(false); setPage(1);
      setRefreshTrigger((value) => value + 1);
      setStatusBanner('Catatan manual berhasil disimpan.');
    } catch (error) {
      setStatusBanner(error instanceof Error ? error.message : 'Catatan manual gagal disimpan.');
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalMatchedRows / PAGE_SIZE));
  const columns = pageRows.length ? Object.keys(pageRows[0]) : [];

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3"><span className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300"><FileSpreadsheet size={20} /></span><div><h2 className="font-bold text-sm sm:text-base">Impor banyak file sekaligus</h2><p className="text-xs text-slate-500 mt-1">Pilih beberapa CSV, Excel, atau JSON, atau tarik file langsung ke area ini. File diproses satu per satu agar penggunaan memori tetap terkendali.</p></div></div>
        <input ref={fileInputRef} type="file" multiple accept=".csv,.xlsx,.xls,.json" onChange={handleFileChange} className="hidden" />
        <div onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }} onDragLeave={() => setIsDragging(false)} onDrop={handleDrop} className={`rounded-2xl border-2 border-dashed p-7 sm:p-9 text-center transition-colors ${isDragging ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30' : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40'}`}>
          <FileUp className="mx-auto text-emerald-600 mb-3" size={28} />
          <p className="text-sm font-semibold">Tarik dan lepaskan beberapa file di sini</p>
          <p className="text-xs text-slate-500 mt-1">CSV · XLSX · XLS · JSON</p>
          <button type="button" disabled={isProcessingFiles} onClick={() => fileInputRef.current?.click()} className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"><Upload size={15} /> Pilih beberapa file</button>
        </div>
        {isProcessingFiles && <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${saveProgress}%` }} /></div>}
        {statusBanner && <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-800 dark:text-emerald-200 flex gap-2"><CheckCircle2 size={15} className="shrink-0" />{statusBanner}</div>}
        {queue.length > 0 && <details open className="rounded-xl border border-slate-200 dark:border-slate-800"><summary className="cursor-pointer px-4 py-3 text-xs font-bold flex justify-between"><span>Daftar file yang diproses ({queue.length})</span><span className="text-slate-500 font-medium">Klik untuk buka / tutup</span></summary><div className="border-t border-slate-100 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">{queue.map((item) => <div key={item.id} className="px-4 py-2.5 flex items-start justify-between gap-3 text-xs"><div className="min-w-0"><p className="font-semibold truncate">{item.name}</p>{item.detail && <p className="text-slate-500 mt-0.5">{item.detail}</p>}</div><span className={`shrink-0 font-bold ${item.status === 'Selesai' ? 'text-emerald-600' : item.status === 'Gagal' ? 'text-rose-600' : 'text-slate-500'}`}>{item.status === 'Membaca' || item.status === 'Menyimpan' ? <Loader2 size={13} className="animate-spin" /> : item.status}</span></div>)}</div></details>}
      </section>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3"><div className="flex flex-wrap gap-2">{CATEGORY_TABS.map((tab) => <button key={tab.id} type="button" onClick={() => { setActiveTab(tab.id); setPage(1); }} className={`px-3 py-2 rounded-xl text-xs font-bold ${activeTab === tab.id ? 'bg-emerald-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>{tab.label} ({(categoryCounts[tab.id] || 0).toLocaleString('id-ID')})</button>)}</div>
          <div className="flex flex-wrap gap-2"><div className="relative"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={searchQuery} onChange={(event) => { setSearchQuery(event.target.value); setPage(1); }} placeholder="Cari data..." className="pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs" /></div><button type="button" onClick={() => setShowManualForm((value) => !value)} className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-emerald-600 text-emerald-700 dark:text-emerald-300 text-xs font-bold"><Plus size={14} /> Catat manual</button></div>
        </div>
        {showManualForm && <form onSubmit={(event) => void handleManualSubmit(event)} className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">{activeTab !== 'produk' && activeTab !== 'karyawan' && <input type="date" value={mDate} onChange={(event) => setMDate(event.target.value)} className="px-3 py-2 rounded-lg border bg-white dark:bg-slate-900 dark:border-slate-700" />}<input required value={mName} onChange={(event) => setMName(event.target.value)} placeholder={activeTab === 'karyawan' ? 'Nama karyawan' : activeTab === 'keuangan' ? 'Keterangan transaksi' : 'Nama produk'} className="px-3 py-2 rounded-lg border bg-white dark:bg-slate-900 dark:border-slate-700" />{(activeTab === 'produk' || activeTab === 'penjualan') && <input type="number" value={mQty} onChange={(event) => setMQty(event.target.value)} placeholder={activeTab === 'produk' ? 'Stok' : 'Qty'} className="px-3 py-2 rounded-lg border bg-white dark:bg-slate-900 dark:border-slate-700" />}{activeTab === 'keuangan' && <select value={mType} onChange={(event) => setMType(event.target.value as 'Pengeluaran' | 'Pemasukan')} className="px-3 py-2 rounded-lg border bg-white dark:bg-slate-900 dark:border-slate-700"><option>Pengeluaran</option><option>Pemasukan</option></select>}<input type="number" required value={mPrice} onChange={(event) => setMPrice(event.target.value)} placeholder={activeTab === 'karyawan' ? 'Gaji bulanan' : 'Harga / nominal'} className="px-3 py-2 rounded-lg border bg-white dark:bg-slate-900 dark:border-slate-700" />{activeTab === 'penjualan' || activeTab === 'produk' ? <input type="number" value={mCost} onChange={(event) => setMCost(event.target.value)} placeholder="Harga modal" className="px-3 py-2 rounded-lg border bg-white dark:bg-slate-900 dark:border-slate-700" /> : null}<button type="submit" className="rounded-lg bg-emerald-600 text-white font-bold px-3 py-2">Simpan</button></form>}
        {isLoadingPage ? <div className="py-12 flex justify-center gap-2 text-xs text-slate-500"><Loader2 className="animate-spin" size={16} /> Memuat data...</div> : pageRows.length === 0 ? <p className="text-xs text-slate-400 text-center py-10">Belum ada data pada kategori ini.</p> : <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800"><table className="w-full text-xs text-left"><thead className="bg-slate-50 dark:bg-slate-800"><tr><th className="p-3">#</th>{columns.map((column) => <th key={column} className="p-3 whitespace-nowrap">{column}</th>)}</tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{pageRows.map((row, index) => <tr key={index}><td className="p-3 text-slate-400">{((page - 1) * PAGE_SIZE + index + 1).toLocaleString('id-ID')}</td>{columns.map((column) => <td key={column} className="p-3 whitespace-nowrap">{String(row[column] ?? '')}</td>)}</tr>)}</tbody></table></div>}
        {totalMatchedRows > 0 && <div className="flex justify-between items-center gap-2 text-xs text-slate-500"><span>Halaman {page} dari {totalPages} · {totalMatchedRows.toLocaleString('id-ID')} baris</span><div className="flex gap-1"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="p-2 rounded-lg border disabled:opacity-40"><ChevronLeft size={15} /></button><button type="button" disabled={page >= totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))} className="p-2 rounded-lg border disabled:opacity-40"><ChevronRight size={15} /></button></div></div>}
      </section>

      {savedDatasets.length > 0 && <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"><div className="flex items-center gap-2"><Database size={16} className="text-emerald-600" /><h3 className="font-bold text-sm">File tersimpan di perangkat</h3></div><div className="divide-y divide-slate-100 dark:divide-slate-800">{savedDatasets.map((dataset) => <div key={dataset.id} className="py-2.5 flex items-center justify-between gap-3 text-xs"><div><p className="font-semibold">{dataset.name}</p><p className="text-slate-500 mt-0.5">{dataset.category} · {(dataset.rowCount || dataset.rows.length).toLocaleString('id-ID')} baris</p></div><button type="button" onClick={() => void removeDataset(dataset.id).then(() => refreshDatasets())} className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40" title="Hapus dataset"><Trash2 size={15} /></button></div>)}</div></section>}
    </div>
  );
}
