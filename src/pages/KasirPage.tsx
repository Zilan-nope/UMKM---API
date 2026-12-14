import {
  ArrowRight,
  Banknote,
  Barcode,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Minus,
  PackageSearch,
  Plus,
  Printer,
  QrCode,
  Search,
  ShoppingCart,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useApp } from '../context/AppContext';
import { queryCategoryPageRows, type DatasetRow } from '../lib/datasetStorage';
import { commitPosSale, createPosProductKey, type PosSaleLine } from '../lib/posService';
import { formatFullRupiah } from '../lib/formatters';
import '../styles/pos.css';

type PaymentMethod = 'Tunai' | 'QRIS' | 'Transfer' | 'E-Wallet';
type DiscountMode = 'nominal' | 'percent';

interface PosProduct {
  productKey: string;
  name: string;
  category: string;
  sku: string;
  barcode: string;
  price: number;
  cost: number;
  stock: number | null;
  minStock: number | null;
}

interface CartItem extends PosProduct {
  quantity: number;
}

interface ReceiptLine {
  name: string;
  quantity: number;
  lineTotal: number;
  unitPrice: number;
}

interface ReceiptData {
  transactionId: string;
  date: Date;
  customerName: string;
  paymentMethod: PaymentMethod;
  items: ReceiptLine[];
  subtotal: number;
  discount: number;
  total: number;
  paid: number;
  change: number;
}

const PRODUCT_PAGE_SIZE = 36;

const POS_DRAFT_KEY = 'smart_umkm_pos_draft_v1';

interface StoredPosDraft {
  cart: CartItem[];
  discountMode: DiscountMode;
  discountValue: string;
}

function readPosDraft(): StoredPosDraft {
  const fallback: StoredPosDraft = { cart: [], discountMode: 'nominal', discountValue: '0' };
  try {
    const raw = sessionStorage.getItem(POS_DRAFT_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredPosDraft>;
    const cart = Array.isArray(parsed.cart)
      ? parsed.cart.filter((item): item is CartItem => Boolean(
          item && typeof item.productKey === 'string' && typeof item.name === 'string' &&
          typeof item.quantity === 'number' && Number.isInteger(item.quantity) && item.quantity > 0 &&
          typeof item.price === 'number' && Number.isFinite(item.price)
        ))
      : [];
    return {
      cart,
      discountMode: parsed.discountMode === 'percent' ? 'percent' : 'nominal',
      discountValue: typeof parsed.discountValue === 'string' ? parsed.discountValue : '0',
    };
  } catch {
    return fallback;
  }
}
const PAYMENT_METHODS: { id: PaymentMethod; label: string; icon: typeof Banknote }[] = [
  { id: 'Tunai', label: 'Tunai', icon: Banknote },
  { id: 'QRIS', label: 'QRIS', icon: QrCode },
  { id: 'Transfer', label: 'Transfer', icon: CreditCard },
  { id: 'E-Wallet', label: 'E-Wallet', icon: Wallet },
];

function fieldValue(row: DatasetRow, aliases: string[]): unknown {
  const lookup = new Map(
    Object.entries(row).map(([key, value]) => [key.toLocaleLowerCase('id-ID').trim(), value])
  );
  for (const alias of aliases) {
    const value = lookup.get(alias.toLocaleLowerCase('id-ID').trim());
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function numericValue(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  const parsed = Number(value.replace(/[^\d.-]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function toProduct(row: DatasetRow): PosProduct | null {
  const name = String(
    fieldValue(row, ['Nama_Produk', 'Nama Produk', 'nama_produk', 'produk', 'nama', 'product', 'item']) || ''
  ).trim();
  if (!name) return null;

  const category = String(fieldValue(row, ['Kategori', 'kategori', 'category', 'jenis']) || 'Umum').trim();
  const sku = String(fieldValue(row, ['Kode_Produk', 'Kode Produk', 'kode_produk', 'SKU', 'sku', 'Kode_Barang', 'Kode Barang', 'kode_barang']) || '').trim();
  const barcode = String(fieldValue(row, ['Barcode', 'barcode', 'Kode_Barcode', 'kode_barcode', 'EAN', 'ean']) || '').trim();
  const price = numericValue(fieldValue(row, [
    'Harga_Jual', 'Harga Jual', 'harga_jual', 'Harga_Satuan', 'Harga Satuan', 'harga_satuan', 'Harga', 'harga', 'price', 'selling_price',
  ]));
  const cost = numericValue(fieldValue(row, ['Harga_Modal', 'Harga Modal', 'harga_modal', 'modal', 'HPP', 'hpp', 'cost', 'buy_price']));
  const stockRaw = fieldValue(row, ['Stok', 'Stok_Saat_Ini', 'Stok Saat Ini', 'stok', 'stock', 'qty', 'jumlah_stok']);
  const minStockRaw = fieldValue(row, ['Stok_Minimum', 'Stok Minimum', 'stok_minimum', 'min_stok', 'minStock']);

  return {
    productKey: createPosProductKey({ sku, barcode, name, category, price }),
    name,
    category: category || 'Umum',
    sku,
    barcode,
    price,
    cost,
    stock: stockRaw === undefined ? null : numericValue(stockRaw),
    minStock: minStockRaw === undefined ? null : numericValue(minStockRaw),
  };
}

function localDateISO(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function KasirPage() {
  const { businessProfile, setActivePage, refreshDatasets } = useApp();
  const [products, setProducts] = useState<PosProduct[]>([]);
  const [totalProducts, setTotalProducts] = useState(0);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productError, setProductError] = useState('');
  const [catalogRefresh, setCatalogRefresh] = useState(0);
  const [page, setPage] = useState(1);
  const [searchText, setSearchText] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Semua');
  const [cart, setCart] = useState<CartItem[]>(() => readPosDraft().cart);
  const [discountMode, setDiscountMode] = useState<DiscountMode>(() => readPosDraft().discountMode);
  const [discountValue, setDiscountValue] = useState(() => readPosDraft().discountValue);
  const [showPayment, setShowPayment] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Tunai');
  const [cashReceived, setCashReceived] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [notice, setNotice] = useState('');
  const searchRef = useRef<HTMLInputElement | null>(null);
  const currency = businessProfile.currency || 'IDR';
  const money = (amount: number) => formatFullRupiah(amount, currency);

  // Draft keranjang tetap tersedia saat pengguna berpindah ke halaman Data & Import.
  useEffect(() => {
    try {
      if (cart.length === 0) {
        sessionStorage.removeItem(POS_DRAFT_KEY);
      } else {
        sessionStorage.setItem(POS_DRAFT_KEY, JSON.stringify({ cart, discountMode, discountValue }));
      }
    } catch {
      // Kasir tetap berfungsi jika penyimpanan sesi browser dibatasi.
    }
  }, [cart, discountMode, discountValue]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1);
      setAppliedSearch(searchText.trim());
      setSelectedCategory('Semua');
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    let active = true;
    setLoadingProducts(true);
    setProductError('');
    queryCategoryPageRows({
      category: 'produk',
      page,
      pageSize: PRODUCT_PAGE_SIZE,
      searchQuery: appliedSearch,
    })
      .then((result) => {
        if (!active) return;
        setProducts(result.rows.map(toProduct).filter((item): item is PosProduct => item !== null));
        setTotalProducts(result.totalMatched);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setProducts([]);
        setTotalProducts(0);
        setProductError(error instanceof Error ? error.message : 'Katalog produk tidak dapat dibaca.');
      })
      .finally(() => {
        if (active) setLoadingProducts(false);
      });
    return () => {
      active = false;
    };
  }, [page, appliedSearch, catalogRefresh]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping = target instanceof HTMLElement && (
        target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
      );
      if (event.key === '/' && !isTyping) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === 'Escape') {
        setShowPayment(false);
        setReceipt(null);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const categories = useMemo(
    () => ['Semua', ...Array.from(new Set(products.map((product) => product.category))).sort((a, b) => a.localeCompare(b, 'id'))],
    [products]
  );
  const visibleProducts = useMemo(
    () => selectedCategory === 'Semua'
      ? products
      : products.filter((product) => product.category === selectedCategory),
    [products, selectedCategory]
  );
  const pageCount = Math.max(1, Math.ceil(totalProducts / PRODUCT_PAGE_SIZE));

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [cart]
  );
  const discountAmount = useMemo(() => {
    const input = Math.max(0, numericValue(discountValue));
    if (discountMode === 'percent') return Math.min(subtotal, Math.round(subtotal * Math.min(input, 100) / 100));
    return Math.min(subtotal, Math.round(input));
  }, [discountMode, discountValue, subtotal]);
  const calculatedLines = useMemo(() => {
    let remainingDiscount = discountAmount;
    return cart.map((item, index) => {
      const rawTotal = item.price * item.quantity;
      const allocated = index === cart.length - 1
        ? Math.min(rawTotal, remainingDiscount)
        : Math.min(rawTotal, Math.round(subtotal > 0 ? discountAmount * rawTotal / subtotal : 0));
      remainingDiscount = Math.max(0, remainingDiscount - allocated);
      return { item, discount: allocated, lineTotal: Math.max(0, rawTotal - allocated) };
    });
  }, [cart, discountAmount, subtotal]);
  const total = Math.max(0, subtotal - discountAmount);
  const received = Math.max(0, numericValue(cashReceived));
  const change = paymentMethod === 'Tunai' ? Math.max(0, received - total) : 0;

  const addToCart = (product: PosProduct) => {
    if (product.price <= 0) {
      setNotice(`Harga ${product.name} belum diatur. Perbarui katalog terlebih dahulu.`);
      return;
    }
    const existing = cart.find((item) => item.productKey === product.productKey);
    const nextQuantity = (existing?.quantity || 0) + 1;
    if (product.stock !== null && nextQuantity > product.stock) {
      setNotice(`Stok ${product.name} hanya ${product.stock}.`);
      return;
    }
    setCart((previous) => {
      const current = previous.find((item) => item.productKey === product.productKey);
      if (current) {
        return previous.map((item) => item.productKey === product.productKey
          ? { ...item, quantity: item.quantity + 1 }
          : item);
      }
      return [...previous, { ...product, quantity: 1 }];
    });
    setNotice('');
  };

  const changeCartQuantity = (productKey: string, quantity: number) => {
    const item = cart.find((entry) => entry.productKey === productKey);
    if (!item) return;
    if (quantity <= 0) {
      setCart((previous) => previous.filter((entry) => entry.productKey !== productKey));
      return;
    }
    if (item.stock !== null && quantity > item.stock) {
      setNotice(`Stok ${item.name} hanya ${item.stock}.`);
      return;
    }
    setCart((previous) => previous.map((entry) => entry.productKey === productKey
      ? { ...entry, quantity }
      : entry));
    setNotice('');
  };

  const openPayment = () => {
    if (cart.length === 0) return;
    setCheckoutError('');
    setCashReceived(String(total));
    setPaymentMethod('Tunai');
    setShowPayment(true);
  };

  const completePayment = async () => {
    if (isSaving || cart.length === 0) return;
    const paid = paymentMethod === 'Tunai' ? received : total;
    if (paymentMethod === 'Tunai' && paid < total) {
      setCheckoutError('Uang yang diterima masih kurang dari total pembayaran.');
      return;
    }

    const now = new Date();
    const transactionId = `POS-${now.getTime()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const lines: PosSaleLine[] = calculatedLines.map(({ item, discount, lineTotal }) => ({
      productKey: item.productKey,
      sku: item.sku,
      barcode: item.barcode,
      name: item.name,
      category: item.category,
      unitPrice: item.price,
      unitCost: item.cost,
      quantity: item.quantity,
      lineTotal,
      discountAmount: discount,
    }));

    setIsSaving(true);
    setCheckoutError('');
    try {
      await commitPosSale({
        transactionId,
        date: localDateISO(now),
        paymentMethod,
        customerName: customerName.trim(),
        items: lines,
      });
    } catch (error) {
      setCheckoutError(error instanceof Error ? error.message : 'Transaksi tidak dapat disimpan.');
      setIsSaving(false);
      return;
    }

    const completedReceipt: ReceiptData = {
      transactionId,
      date: now,
      customerName: customerName.trim(),
      paymentMethod,
      items: calculatedLines.map(({ item, lineTotal }) => ({
        name: item.name,
        quantity: item.quantity,
        lineTotal,
        unitPrice: item.price,
      })),
      subtotal,
      discount: discountAmount,
      total,
      paid,
      change: paymentMethod === 'Tunai' ? Math.max(0, paid - total) : 0,
    };

    setCart([]);
    setDiscountValue('0');
    setCustomerName('');
    setShowPayment(false);
    setReceipt(completedReceipt);
    setIsSaving(false);
    setNotice('Transaksi berhasil disimpan.');

    try {
      await refreshDatasets();
      const result = await queryCategoryPageRows({
        category: 'produk',
        page,
        pageSize: PRODUCT_PAGE_SIZE,
        searchQuery: appliedSearch,
      });
      setProducts(result.rows.map(toProduct).filter((item): item is PosProduct => item !== null));
      setTotalProducts(result.totalMatched);
    } catch {
      setNotice('Transaksi tersimpan. Katalog akan diperbarui saat halaman kasir dibuka kembali.');
    }
  };

  const handleSearchKeyDown = async (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const query = searchText.trim();
    if (!query) return;

    // Barcode scanner USB biasanya mengirim input sebagai keyboard lalu menekan Enter.
    try {
      const result = await queryCategoryPageRows({
        category: 'produk',
        page: 1,
        pageSize: 3,
        searchQuery: query,
      });
      if (result.totalMatched === 1) {
        const product = toProduct(result.rows[0]);
        const scannedCodes = product
          ? [product.barcode, product.sku].filter(Boolean).map((code) => code.trim().toLocaleLowerCase('id-ID'))
          : [];
        if (product && scannedCodes.includes(query.toLocaleLowerCase('id-ID'))) {
          addToCart(product);
          setSelectedCategory('Semua');
          setSearchText('');
          setPage(1);
          setAppliedSearch('');
          return;
        }
      }
    } catch {
      // Jika pencarian barcode gagal, tetap jalankan pencarian katalog biasa di bawah.
    }

    setPage(1);
    setAppliedSearch(query);
  };

  return (
    <div className="pos-page">
      <div className="pos-toolbar">
        <div>
          <div className="pos-eyebrow"><span className="pos-live-dot" /> KASIR AKTIF</div>
          <h2>Transaksi penjualan</h2>
          <p>Pilih produk, atur jumlah, lalu selesaikan pembayaran.</p>
        </div>
        <div className="pos-toolbar-actions">
          <button type="button" className="pos-secondary-button" onClick={() => setActivePage('database')}>
            <PackageSearch size={16} /> Kelola produk
          </button>
          <div className="pos-local-status"><span /> Tersimpan di perangkat</div>
        </div>
      </div>

      {notice && (
        <div className="pos-notice" role="status">
          <CheckCircle2 size={16} />
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Tutup pemberitahuan"><X size={15} /></button>
        </div>
      )}

      <div className="pos-workspace-grid">
        <section className="pos-catalog-panel" aria-label="Katalog produk">
          <div className="pos-catalog-head">
            <div>
              <h3>Katalog produk</h3>
              <p>{totalProducts.toLocaleString('id-ID')} produk tercatat</p>
            </div>
            <span className="pos-shortcut-hint">Tekan <kbd>/</kbd> untuk mencari</span>
          </div>

          <label className="pos-search-box">
            <Search size={18} />
            <input
              ref={searchRef}
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Cari nama, SKU, atau scan barcode…"
              aria-label="Cari produk atau masukkan barcode"
            />
            <Barcode size={18} className="pos-search-barcode" />
          </label>

          {categories.length > 1 && (
            <div className="pos-category-strip" aria-label="Filter kategori produk">
              {categories.map((category) => (
                <button
                  type="button"
                  key={category}
                  className={selectedCategory === category ? 'is-selected' : ''}
                  onClick={() => setSelectedCategory(category)}
                >
                  {category}
                </button>
              ))}
            </div>
          )}

          {loadingProducts ? (
            <div className="pos-empty-state"><span className="pos-spinner" /> Memuat katalog dari penyimpanan lokal…</div>
          ) : productError ? (
            <div className="pos-empty-state pos-empty-error">
              <PackageSearch size={30} />
              <strong>Katalog belum dapat dibaca</strong>
              <span>{productError}</span>
              <button type="button" className="pos-secondary-button" onClick={() => setCatalogRefresh((value) => value + 1)}>Coba lagi</button>
            </div>
          ) : visibleProducts.length === 0 ? (
            <div className="pos-empty-state">
              <PackageSearch size={34} />
              <strong>{totalProducts === 0 ? 'Belum ada katalog produk' : 'Produk tidak ditemukan'}</strong>
              <span>
                {totalProducts === 0
                  ? 'Impor file produk melalui Data & Import. Kolom yang disarankan: Nama_Produk, Harga_Jual, Stok, Kategori, dan Kode_Produk.'
                  : 'Ubah kata pencarian atau pilih kategori lain.'}
              </span>
              {totalProducts === 0 && (
                <button type="button" className="pos-primary-button" onClick={() => setActivePage('database')}>
                  Buka Data & Import <ArrowRight size={16} />
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="pos-product-grid">
                {visibleProducts.map((product) => {
                  const unavailable = product.stock !== null && product.stock <= 0;
                  const lowStock = product.stock !== null && product.minStock !== null && product.minStock > 0 && product.stock <= product.minStock;
                  return (
                    <article className={`pos-product-card ${unavailable ? 'is-unavailable' : ''}`} key={product.productKey}>
                      <div className="pos-product-card-top">
                        <span className="pos-product-category">{product.category}</span>
                        {product.stock === null ? (
                          <span className="pos-stock-pill is-untracked">Stok —</span>
                        ) : (
                          <span className={`pos-stock-pill ${unavailable ? 'is-empty' : lowStock ? 'is-low' : ''}`}>
                            {unavailable ? 'Habis' : `Stok ${product.stock}`}
                          </span>
                        )}
                      </div>
                      <h4>{product.name}</h4>
                      <div className="pos-product-card-bottom">
                        <strong>{money(product.price)}</strong>
                        <button
                          type="button"
                          onClick={() => addToCart(product)}
                          disabled={unavailable || product.price <= 0}
                          aria-label={`Tambah ${product.name} ke keranjang`}
                          title={product.price <= 0 ? 'Atur harga jual terlebih dahulu' : unavailable ? 'Stok habis' : 'Tambah ke keranjang'}
                        >
                          <Plus size={17} />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
              <div className="pos-pagination">
                <span>Halaman {page} dari {pageCount}</span>
                <div>
                  <button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1} aria-label="Halaman sebelumnya"><ChevronLeft size={17} /></button>
                  <button type="button" onClick={() => setPage((value) => Math.min(pageCount, value + 1))} disabled={page >= pageCount} aria-label="Halaman berikutnya"><ChevronRight size={17} /></button>
                </div>
              </div>
            </>
          )}
        </section>

        <aside className="pos-cart-panel" aria-label="Keranjang transaksi">
          <div className="pos-cart-header">
            <div>
              <h3>Keranjang</h3>
              <p>{cart.reduce((sum, item) => sum + item.quantity, 0)} item · {cart.length} jenis produk</p>
            </div>
            <span className="pos-cart-icon"><ShoppingCart size={19} /></span>
          </div>

          <div className="pos-cart-items">
            {cart.length === 0 ? (
              <div className="pos-cart-empty">
                <ShoppingCart size={28} />
                <strong>Keranjang masih kosong</strong>
                <span>Pilih produk dari katalog untuk memulai transaksi.</span>
              </div>
            ) : cart.map((item) => (
              <div className="pos-cart-item" key={item.productKey}>
                <div className="pos-cart-item-copy">
                  <strong>{item.name}</strong>
                  <span>{money(item.price)} / unit</span>
                </div>
                <div className="pos-cart-item-actions">
                  <div className="pos-quantity-control">
                    <button type="button" onClick={() => changeCartQuantity(item.productKey, item.quantity - 1)} aria-label={`Kurangi ${item.name}`}><Minus size={13} /></button>
                    <span>{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() => changeCartQuantity(item.productKey, item.quantity + 1)}
                      disabled={item.stock !== null && item.quantity >= item.stock}
                      aria-label={`Tambah ${item.name}`}
                    ><Plus size={13} /></button>
                  </div>
                  <strong className="pos-line-total">{money(item.price * item.quantity)}</strong>
                  <button type="button" className="pos-remove-item" onClick={() => changeCartQuantity(item.productKey, 0)} aria-label={`Hapus ${item.name}`}><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>

          <div className="pos-cart-summary">
            <div className="pos-discount-row">
              <label htmlFor="pos-discount">Diskon transaksi</label>
              <div className="pos-discount-control">
                <input
                  id="pos-discount"
                  inputMode="decimal"
                  type="number"
                  min="0"
                  max={discountMode === 'percent' ? 100 : subtotal}
                  value={discountValue}
                  onChange={(event) => setDiscountValue(event.target.value)}
                  disabled={cart.length === 0}
                />
                <select value={discountMode} onChange={(event) => setDiscountMode(event.target.value as DiscountMode)} disabled={cart.length === 0} aria-label="Jenis diskon">
                  <option value="nominal">Rp</option>
                  <option value="percent">%</option>
                </select>
              </div>
            </div>
            <div className="pos-total-row"><span>Subtotal</span><strong>{money(subtotal)}</strong></div>
            <div className="pos-total-row pos-discount-total"><span>Diskon</span><strong>− {money(discountAmount)}</strong></div>
            <div className="pos-grand-total"><span>Total pembayaran</span><strong>{money(total)}</strong></div>
            <button type="button" className="pos-checkout-button" onClick={openPayment} disabled={cart.length === 0}>
              Lanjut pembayaran <ArrowRight size={17} />
            </button>
            <button type="button" className="pos-clear-cart" onClick={() => { setCart([]); setDiscountValue('0'); }} disabled={cart.length === 0}>
              Kosongkan keranjang
            </button>
          </div>
        </aside>
      </div>

      {showPayment && (
        <div className="pos-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !isSaving) setShowPayment(false); }}>
          <section className="pos-payment-modal" role="dialog" aria-modal="true" aria-labelledby="pos-payment-title">
            <div className="pos-modal-heading">
              <div>
                <span className="pos-modal-eyebrow">CHECKOUT</span>
                <h3 id="pos-payment-title">Selesaikan pembayaran</h3>
              </div>
              <button type="button" onClick={() => setShowPayment(false)} disabled={isSaving} aria-label="Tutup pembayaran"><X size={19} /></button>
            </div>
            <div className="pos-payment-total"><span>Total yang harus dibayar</span><strong>{money(total)}</strong></div>
            <div className="pos-payment-field">
              <label>Metode pembayaran</label>
              <div className="pos-payment-methods">
                {PAYMENT_METHODS.map((method) => {
                  const Icon = method.icon;
                  return (
                    <button type="button" key={method.id} className={paymentMethod === method.id ? 'is-selected' : ''} onClick={() => setPaymentMethod(method.id)}>
                      <Icon size={18} /><span>{method.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            {paymentMethod === 'Tunai' && (
              <div className="pos-payment-field">
                <label htmlFor="pos-cash-received">Uang diterima</label>
                <input id="pos-cash-received" type="number" min={total} inputMode="numeric" value={cashReceived} onChange={(event) => setCashReceived(event.target.value)} />
                <div className="pos-quick-cash">
                  <button type="button" onClick={() => setCashReceived(String(total))}>Uang pas</button>
                  {[50000, 100000, 200000].filter((amount) => amount >= total).slice(0, 2).map((amount) => (
                    <button type="button" key={amount} onClick={() => setCashReceived(String(amount))}>{money(amount)}</button>
                  ))}
                </div>
                <div className="pos-change-row"><span>Kembalian</span><strong>{money(change)}</strong></div>
              </div>
            )}
            <div className="pos-payment-field">
              <label htmlFor="pos-customer">Nama pelanggan <span>(opsional)</span></label>
              <input id="pos-customer" type="text" maxLength={80} value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder="Nama pelanggan" />
            </div>
            {checkoutError && <p className="pos-checkout-error" role="alert">{checkoutError}</p>}
            <button type="button" className="pos-checkout-button" onClick={completePayment} disabled={isSaving || (paymentMethod === 'Tunai' && received < total)}>
              {isSaving ? 'Menyimpan transaksi…' : `Konfirmasi ${money(total)}`}
              {!isSaving && <CheckCircle2 size={17} />}
            </button>
            <p className="pos-payment-footnote">Transaksi disimpan lokal. Stok ikut diperbarui jika kolom stok tersedia pada katalog produk.</p>
          </section>
        </div>
      )}

      {receipt && (
        <div className="pos-modal-backdrop" role="presentation">
          <section className="pos-receipt-modal" role="dialog" aria-modal="true" aria-labelledby="pos-receipt-title">
            <div className="pos-receipt-success"><CheckCircle2 size={32} /><strong id="pos-receipt-title">Transaksi berhasil</strong><span>{receipt.transactionId}</span></div>
            <div className="pos-receipt-print">
              <div className="pos-receipt-brand">
                <strong>{businessProfile.name || 'Usaha Anda'}</strong>
                <span>{businessProfile.city}</span>
              </div>
              <div className="pos-receipt-meta"><span>No. {receipt.transactionId}</span><span>{receipt.date.toLocaleString('id-ID')}</span></div>
              {receipt.customerName && <p className="pos-receipt-customer">Pelanggan: {receipt.customerName}</p>}
              <div className="pos-receipt-lines">
                {receipt.items.map((item, index) => (
                  <div className="pos-receipt-line" key={`${item.name}-${index}`}>
                    <span>{item.name} × {item.quantity}</span><strong>{money(item.lineTotal)}</strong>
                  </div>
                ))}
              </div>
              <div className="pos-receipt-totals">
                <div><span>Subtotal</span><strong>{money(receipt.subtotal)}</strong></div>
                <div><span>Diskon</span><strong>− {money(receipt.discount)}</strong></div>
                <div className="pos-receipt-grand"><span>Total</span><strong>{money(receipt.total)}</strong></div>
                <div><span>Pembayaran ({receipt.paymentMethod})</span><strong>{money(receipt.paid)}</strong></div>
                {receipt.paymentMethod === 'Tunai' && <div><span>Kembalian</span><strong>{money(receipt.change)}</strong></div>}
              </div>
              <p className="pos-receipt-thanks">Terima kasih telah berbelanja.</p>
            </div>
            <div className="pos-receipt-actions">
              <button type="button" className="pos-secondary-button" onClick={() => window.print()}><Printer size={16} /> Cetak struk</button>
              <button type="button" className="pos-primary-button" onClick={() => setReceipt(null)}>Transaksi baru</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default KasirPage;
