import {
  CHUNK_SIZE,
  computeDatasetRollup,
  type DatasetRollup,
  type DatasetRow,
  type SavedDataset,
} from './datasetStorage';

const DB_NAME = 'smart_umkm_scale_db_v3';
const DB_VERSION = 1;
const STORE_META = 'datasets_meta';
const STORE_CHUNKS = 'dataset_chunks';
const POS_DATASET_ID = 'pos_sales_transactions';
const POS_DATASET_NAME = 'Transaksi_Kasir.csv';

interface DatasetMetaRecord {
  id: string;
  name: string;
  category: string;
  rowCount: number;
  chunkCount: number;
  rollup: DatasetRollup;
  sampleRows: DatasetRow[];
  createdAt: string;
  updatedAt: string;
}

interface DatasetChunkRecord {
  chunkKey: string;
  datasetId: string;
  chunkIndex: number;
  rows: DatasetRow[];
}

export interface PosSaleLine {
  productKey: string;
  sku: string;
  barcode: string;
  name: string;
  category: string;
  unitPrice: number;
  unitCost: number;
  quantity: number;
  lineTotal: number;
  discountAmount: number;
}

export interface PosSaleInput {
  transactionId: string;
  date: string;
  paymentMethod: string;
  customerName: string;
  items: PosSaleLine[];
}

interface ProductLocation {
  meta: DatasetMetaRecord;
  chunk: DatasetChunkRecord;
  rowIndex: number;
  row: DatasetRow;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Browser ini tidak mendukung IndexedDB.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Gagal membuka database lokal.'));
  });
}

function readAllMetas(db: IDBDatabase): Promise<DatasetMetaRecord[]> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_META, 'readonly');
    const request = transaction.objectStore(STORE_META).getAll();
    request.onsuccess = () => resolve((request.result as DatasetMetaRecord[]) || []);
    request.onerror = () => reject(request.error ?? new Error('Gagal membaca metadata produk.'));
  });
}

function readChunk(db: IDBDatabase, key: string): Promise<DatasetChunkRecord | undefined> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_CHUNKS, 'readonly');
    const request = transaction.objectStore(STORE_CHUNKS).get(key);
    request.onsuccess = () => resolve(request.result as DatasetChunkRecord | undefined);
    request.onerror = () => reject(request.error ?? new Error('Gagal membaca blok data.'));
  });
}

function normalize(value: unknown): string {
  return String(value ?? '').trim().toLocaleLowerCase('id-ID').replace(/\s+/g, ' ');
}

function numberValue(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  const parsed = Number(value.replace(/[^\d.-]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function findField(row: DatasetRow, aliases: string[]): { key: string; value: unknown } | undefined {
  const normalized = new Map(Object.keys(row).map((key) => [key.toLocaleLowerCase('id-ID').trim(), key]));
  for (const alias of aliases) {
    const key = normalized.get(alias.toLocaleLowerCase('id-ID').trim());
    if (key !== undefined && row[key] !== undefined && row[key] !== null && row[key] !== '') {
      return { key, value: row[key] };
    }
  }
  return undefined;
}

function productKeyFromRow(row: DatasetRow): string {
  const code = findField(row, [
    'Kode_Produk', 'Kode Produk', 'kode_produk', 'SKU', 'sku', 'Barcode', 'barcode', 'Kode_Barcode', 'Kode Barang', 'kode_barang',
  ]);
  const name = findField(row, ['Nama_Produk', 'Nama Produk', 'nama_produk', 'produk', 'nama', 'product', 'item']);
  const category = findField(row, ['Kategori', 'kategori', 'category', 'jenis']);
  const price = findField(row, ['Harga_Jual', 'Harga Jual', 'harga_jual', 'Harga_Satuan', 'Harga Satuan', 'harga_satuan', 'Harga', 'harga', 'price', 'selling_price']);
  if (code?.value) return `code:${normalize(code.value)}`;
  return `product:${normalize(name?.value)}|${normalize(category?.value || 'Umum')}|${numberValue(price?.value)}`;
}

export function createPosProductKey(product: {
  sku?: string;
  barcode?: string;
  name: string;
  category: string;
  price: number;
}): string {
  const code = product.sku || product.barcode;
  if (code) return `code:${normalize(code)}`;
  return `product:${normalize(product.name)}|${normalize(product.category || 'Umum')}|${numberValue(product.price)}`;
}

function emptyRollup(): DatasetRollup {
  return computeDatasetRollup('penjualan', []);
}

function mergeNumericMaps(
  left: Record<string, { count: number; revenue: number }> = {},
  right: Record<string, { count: number; revenue: number }> = {}
): Record<string, { count: number; revenue: number }> {
  const merged = { ...left };
  for (const [key, value] of Object.entries(right)) {
    const previous = merged[key] || { count: 0, revenue: 0 };
    merged[key] = {
      count: previous.count + value.count,
      revenue: previous.revenue + value.revenue,
    };
  }
  return merged;
}

function mergeRollups(base: DatasetRollup, incoming: DatasetRollup): DatasetRollup {
  const dailyStats = { ...(base.dailyStats || {}) };
  for (const [date, next] of Object.entries(incoming.dailyStats || {})) {
    const previous = dailyStats[date] || {
      transactions: 0,
      revenue: 0,
      actualHpp: 0,
      expense: 0,
      otherIncome: 0,
      topProducts: [],
    };
    const top = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const item of [...previous.topProducts, ...next.topProducts]) {
      const old = top.get(item.name) || { name: item.name, qty: 0, revenue: 0 };
      old.qty += item.qty;
      old.revenue += item.revenue;
      top.set(item.name, old);
    }
    dailyStats[date] = {
      transactions: previous.transactions + next.transactions,
      revenue: previous.revenue + next.revenue,
      actualHpp: previous.actualHpp + next.actualHpp,
      expense: previous.expense + next.expense,
      otherIncome: previous.otherIncome + next.otherIncome,
      topProducts: [...top.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    };
  }

  const productSales = { ...(base.productSales || {}) };
  for (const [key, next] of Object.entries(incoming.productSales || {})) {
    const previous = productSales[key] || {
      name: next.name,
      category: next.category,
      qtySold: 0,
      revenue: 0,
      grossProfit: 0,
      hasActualHpp: false,
    };
    productSales[key] = {
      ...previous,
      qtySold: previous.qtySold + next.qtySold,
      revenue: previous.revenue + next.revenue,
      grossProfit: previous.grossProfit + next.grossProfit,
      hasActualHpp: previous.hasActualHpp || next.hasActualHpp,
    };
  }

  return {
    totalRows: base.totalRows + incoming.totalRows,
    transactions: base.transactions + incoming.transactions,
    revenue: base.revenue + incoming.revenue,
    actualHpp: base.actualHpp + incoming.actualHpp,
    grossProfit: base.grossProfit + incoming.grossProfit,
    expense: base.expense + incoming.expense,
    otherIncome: base.otherIncome + incoming.otherIncome,
    monthlyPayroll: base.monthlyPayroll + incoming.monthlyPayroll,
    productSku: base.productSku + incoming.productSku,
    stockUnits: base.stockUnits + incoming.stockUnits,
    inventoryAssetValue: base.inventoryAssetValue + incoming.inventoryAssetValue,
    dailyStats,
    productSales,
    paymentBreakdown: mergeNumericMaps(base.paymentBreakdown, incoming.paymentBreakdown),
    categoryBreakdown: mergeNumericMaps(base.categoryBreakdown, incoming.categoryBreakdown),
    lowStockItems: [...(base.lowStockItems || []), ...(incoming.lowStockItems || [])],
  };
}

function mapMeta(meta: DatasetMetaRecord): SavedDataset {
  return {
    id: meta.id,
    name: meta.name,
    category: meta.category,
    rowCount: meta.rowCount,
    rollup: meta.rollup,
    rows: meta.sampleRows || [],
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
  };
}

/**
 * Commit kasir dalam satu transaksi IndexedDB: stok produk yang tersedia dikurangi
 * dan baris penjualan ditambahkan ke dataset `penjualan` untuk analitik/laporan.
 */
export async function commitPosSale(input: PosSaleInput): Promise<SavedDataset> {
  if (!input.items.length) throw new Error('Keranjang masih kosong.');
  const db = await openDatabase();
  try {
    const metas = await readAllMetas(db);
    const productMetas = metas.filter((meta) => meta.category.toLowerCase() === 'produk');
    const wantedKeys = new Set(input.items.map((item) => item.productKey));
    const matches = new Map<string, ProductLocation[]>();

    // Satu pemindaian atas blok katalog untuk memverifikasi setiap produk yang dijual.
    for (const meta of productMetas) {
      for (let chunkIndex = 0; chunkIndex < meta.chunkCount; chunkIndex += 1) {
        const chunk = await readChunk(db, `${meta.id}::${chunkIndex}`);
        if (!chunk) continue;
        chunk.rows.forEach((row, rowIndex) => {
          const key = productKeyFromRow(row);
          if (!wantedKeys.has(key)) return;
          const list = matches.get(key) || [];
          list.push({ meta, chunk, rowIndex, row });
          matches.set(key, list);
        });
      }
    }

    const changedChunks = new Map<string, DatasetChunkRecord>();
    const changedProductMetas = new Map<string, DatasetMetaRecord>();

    for (const line of input.items) {
      const found = matches.get(line.productKey) || [];
      if (found.length === 0) {
        throw new Error(`Produk "${line.name}" tidak ditemukan lagi di katalog. Muat ulang halaman kasir.`);
      }
      if (found.length > 1) {
        throw new Error(`Identitas produk "${line.name}" tidak unik. Tambahkan Kode_Produk atau Barcode pada katalog sebelum checkout agar stok tidak salah dikurangi.`);
      }

      const location = found[0];
      const chunkKey = location.chunk.chunkKey;
      const changedChunk = changedChunks.get(chunkKey) || {
        ...location.chunk,
        rows: location.chunk.rows.slice(),
      };
      const row = { ...changedChunk.rows[location.rowIndex] };
      const stockField = findField(row, ['Stok', 'Stok_Saat_Ini', 'Stok Saat Ini', 'stok', 'stock', 'qty', 'jumlah_stok']);

      if (stockField) {
        const currentStock = numberValue(stockField.value);
        if (currentStock < line.quantity) {
          throw new Error(`Stok ${line.name} tidak cukup. Tersedia ${currentStock}, diminta ${line.quantity}.`);
        }
        const nextStock = currentStock - line.quantity;
        row[stockField.key] = nextStock;

        const meta = changedProductMetas.get(location.meta.id) || {
          ...location.meta,
          rollup: {
            ...(location.meta.rollup || computeDatasetRollup('produk', [])),
            lowStockItems: [...(location.meta.rollup?.lowStockItems || [])],
          },
          sampleRows: (location.meta.sampleRows || []).slice(),
        };
        const costField = findField(row, ['Harga_Modal', 'Harga Modal', 'harga_modal', 'modal', 'hpp', 'cost', 'buy_price']);
        const minField = findField(row, ['Stok_Minimum', 'Stok Minimum', 'stok_minimum', 'min_stok', 'minStock']);
        const minStock = numberValue(minField?.value);
        const unitCost = numberValue(costField?.value);
        meta.rollup.stockUnits = Math.max(0, meta.rollup.stockUnits + (nextStock - currentStock));
        meta.rollup.inventoryAssetValue = Math.max(
          0,
          meta.rollup.inventoryAssetValue + (nextStock - currentStock) * unitCost
        );
        meta.rollup.lowStockItems = meta.rollup.lowStockItems.filter(
          (item) => !(item.name === line.name && item.stock === currentStock && item.minStock === minStock)
        );
        if (minStock > 0 && nextStock <= minStock) {
          meta.rollup.lowStockItems.push({ name: line.name, stock: nextStock, minStock });
        }
        meta.updatedAt = new Date().toISOString();
        meta.sampleRows = meta.sampleRows.map((sample) =>
          productKeyFromRow(sample) === line.productKey ? { ...sample, [stockField.key]: nextStock } : sample
        );
        changedProductMetas.set(meta.id, meta);
      }

      changedChunk.rows[location.rowIndex] = row;
      changedChunks.set(chunkKey, changedChunk);
    }

    const saleRows: DatasetRow[] = input.items.map((line) => ({
      No_Transaksi: input.transactionId,
      Tanggal: input.date,
      Nama_Produk: line.name,
      Kode_Produk: line.sku || line.barcode || '',
      Kategori: line.category || 'Umum',
      Qty: line.quantity,
      Harga_Modal: line.unitCost > 0 ? line.unitCost : '',
      Harga_Satuan: line.unitPrice,
      Diskon: line.discountAmount,
      Total: line.lineTotal,
      Metode_Bayar: input.paymentMethod,
      Nama_Pelanggan: input.customerName || '',
      Status: 'Selesai',
    }));

    const saleRollup = computeDatasetRollup('penjualan', saleRows);
    // POS menyimpan satu baris per produk dalam satu struk; jumlah transaksi harus per struk, bukan per baris.
    saleRollup.transactions = 1;
    const dayBucket = saleRollup.dailyStats[input.date];
    if (dayBucket) dayBucket.transactions = 1;
    const paymentBucket = saleRollup.paymentBreakdown[input.paymentMethod];
    if (paymentBucket) paymentBucket.count = 1;
    const existingSalesMeta = metas.find((meta) => meta.id === POS_DATASET_ID);
    const now = new Date().toISOString();
    const salesMeta: DatasetMetaRecord = existingSalesMeta
      ? {
          ...existingSalesMeta,
          rollup: mergeRollups(existingSalesMeta.rollup || emptyRollup(), saleRollup),
          rowCount: existingSalesMeta.rowCount + saleRows.length,
          sampleRows: (existingSalesMeta.sampleRows || []).slice(),
          updatedAt: now,
        }
      : {
          id: POS_DATASET_ID,
          name: POS_DATASET_NAME,
          category: 'penjualan',
          rowCount: saleRows.length,
          chunkCount: 0,
          rollup: saleRollup,
          sampleRows: saleRows.slice(0, 25),
          createdAt: now,
          updatedAt: now,
        };

    const chunksToWrite: DatasetChunkRecord[] = [...changedChunks.values()];
    if (existingSalesMeta && existingSalesMeta.chunkCount > 0) {
      const lastIndex = existingSalesMeta.chunkCount - 1;
      const lastChunk = await readChunk(db, `${POS_DATASET_ID}::${lastIndex}`);
      if (!lastChunk) throw new Error('Blok transaksi kasir terakhir tidak ditemukan. Tidak ada perubahan yang disimpan.');
      let currentIndex = lastIndex;
      let buffer = lastChunk.rows.slice();
      for (const saleRow of saleRows) {
        if (buffer.length >= CHUNK_SIZE) {
          chunksToWrite.push({
            chunkKey: `${POS_DATASET_ID}::${currentIndex}`,
            datasetId: POS_DATASET_ID,
            chunkIndex: currentIndex,
            rows: buffer,
          });
          currentIndex += 1;
          buffer = [];
        }
        buffer.push(saleRow);
        if (salesMeta.sampleRows.length < 25) salesMeta.sampleRows.push(saleRow);
      }
      chunksToWrite.push({
        chunkKey: `${POS_DATASET_ID}::${currentIndex}`,
        datasetId: POS_DATASET_ID,
        chunkIndex: currentIndex,
        rows: buffer,
      });
      salesMeta.chunkCount = currentIndex + 1;
    } else {
      let currentIndex = 0;
      for (let offset = 0; offset < saleRows.length; offset += CHUNK_SIZE) {
        chunksToWrite.push({
          chunkKey: `${POS_DATASET_ID}::${currentIndex}`,
          datasetId: POS_DATASET_ID,
          chunkIndex: currentIndex,
          rows: saleRows.slice(offset, offset + CHUNK_SIZE),
        });
        currentIndex += 1;
      }
      salesMeta.chunkCount = currentIndex;
      if (existingSalesMeta) {
        for (const saleRow of saleRows) {
          if (salesMeta.sampleRows.length >= 25) break;
          salesMeta.sampleRows.push(saleRow);
        }
      }
    }

    const transaction = db.transaction([STORE_META, STORE_CHUNKS], 'readwrite');
    const metaStore = transaction.objectStore(STORE_META);
    const chunkStore = transaction.objectStore(STORE_CHUNKS);
    for (const chunk of chunksToWrite) chunkStore.put(chunk);
    for (const meta of changedProductMetas.values()) metaStore.put(meta);
    metaStore.put(salesMeta);

    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Gagal menyimpan transaksi kasir.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Transaksi kasir dibatalkan. Tidak ada perubahan yang disimpan.'));
    });

    return mapMeta(salesMeta);
  } finally {
    db.close();
  }
}
