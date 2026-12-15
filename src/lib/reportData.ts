import type { DatasetRow } from './datasetStorage';
import { parseFlexibleDateIso } from './timeAnalytics';

const DB_NAME = 'smart_umkm_scale_db_v3';
const STORE_META = 'datasets_meta';
const STORE_CHUNKS = 'dataset_chunks';
const POS_DATASET_ID = 'pos_sales_transactions';

interface DatasetMetaRecord {
  id: string;
  chunkCount: number;
}

interface DatasetChunkRecord {
  chunkKey: string;
  rows: DatasetRow[];
}

export interface PosCashierFilter {
  startDate?: string;
  endDate?: string;
  productName?: string;
}

function openReportDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Penyimpanan lokal tidak didukung oleh browser ini.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
        const chunks = db.createObjectStore(STORE_CHUNKS, { keyPath: 'chunkKey' });
        chunks.createIndex('by_dataset', 'datasetId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Database lokal tidak dapat dibuka.'));
  });
}

function readMeta(db: IDBDatabase): Promise<DatasetMetaRecord | undefined> {
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_META, 'readonly').objectStore(STORE_META).get(POS_DATASET_ID);
    request.onsuccess = () => resolve(request.result as DatasetMetaRecord | undefined);
    request.onerror = () => reject(request.error ?? new Error('Metadata transaksi kasir gagal dibaca.'));
  });
}

function readChunk(db: IDBDatabase, index: number): Promise<DatasetChunkRecord | undefined> {
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_CHUNKS, 'readonly')
      .objectStore(STORE_CHUNKS).get(`${POS_DATASET_ID}::${index}`);
    request.onsuccess = () => resolve(request.result as DatasetChunkRecord | undefined);
    request.onerror = () => reject(request.error ?? new Error(`Blok transaksi ${index + 1} gagal dibaca.`));
  });
}

function fieldValue(row: DatasetRow, aliases: string[]): unknown {
  const fields = new Map(Object.entries(row).map(([key, value]) => [key.toLowerCase().replace(/[\s_-]/g, ''), value]));
  for (const alias of aliases) {
    const value = fields.get(alias.toLowerCase().replace(/[\s_-]/g, ''));
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

/** Reads POS chunks one at a time and keeps only rows matching the selected report filters. */
export async function loadPosCashierRows(filter: PosCashierFilter = {}): Promise<DatasetRow[]> {
  const db = await openReportDatabase();
  try {
    const meta = await readMeta(db);
    if (!meta) return [];

    const rows: DatasetRow[] = [];
    const normalizedProduct = filter.productName?.trim().toLocaleLowerCase('id-ID');
    for (let index = 0; index < meta.chunkCount; index += 1) {
      const chunk = await readChunk(db, index);
      if (!chunk?.rows?.length) continue;
      for (const row of chunk.rows) {
        if (filter.startDate || filter.endDate) {
          const date = parseFlexibleDateIso(fieldValue(row, ['Tanggal', 'Date', 'Transaction Date']));
          if (!date || (filter.startDate && date < filter.startDate) || (filter.endDate && date > filter.endDate)) continue;
        }
        if (normalizedProduct) {
          const product = String(fieldValue(row, ['Nama_Produk', 'Nama_Barang', 'Produk', 'Product']) ?? '').trim().toLocaleLowerCase('id-ID');
          if (product !== normalizedProduct) continue;
        }
        rows.push(row);
      }
    }
    return rows;
  } finally {
    db.close();
  }
}
