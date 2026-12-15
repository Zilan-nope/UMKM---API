import {
  Loader2,
  MessageCircle,
  RotateCcw,
  Send,
  Settings,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../context/AppContext';
import { askSmartAi, getProviderLabel, loadSavedApiKey, type ChatTurn } from '../lib/aiProviders';
import { buildUnifiedBusinessSnapshot, type UnifiedBusinessSnapshot } from '../lib/analyticsEngine';
import { formatCompactRupiah, formatFullRupiah, formatPercent } from '../lib/formatters';

interface ChatMessage { id: string; sender: 'ai' | 'user'; text: string; time: string; }
const STARTER_CHIPS = ['Ringkasan kondisi usaha 📊', 'Produk paling laris?', 'Stok yang perlu ditambah?', 'Bagaimana laba dan pengeluaran?'];

function renderInlineBold(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) => part.startsWith('**') && part.endsWith('**') && part.length > 4
    ? <strong key={index} className="font-bold text-slate-950 dark:text-white">{part.slice(2, -2)}</strong>
    : <span key={index}>{part}</span>);
}

function FormattedAiMessage({ text }: { text: string }) {
  return <div className="space-y-2 text-sm leading-relaxed">{text.split('\n').map((line, index) => {
    const value = line.trim();
    if (!value) return <div key={index} className="h-1" />;
    if (/^#{1,3}\s/.test(value)) return <p key={index} className="font-bold text-emerald-700 dark:text-emerald-300">{renderInlineBold(value.replace(/^#{1,3}\s+/, ''))}</p>;
    if (/^(\d+\.|[-•*])\s+/.test(value)) return <p key={index} className="pl-2 border-l-2 border-emerald-500/50">{renderInlineBold(value)}</p>;
    return <p key={index}>{renderInlineBold(value)}</p>;
  })}</div>;
}

function buildConciseContext(businessName: string, currency: string, snap: UnifiedBusinessSnapshot): string {
  const money = (value: number) => formatFullRupiah(value, currency);
  const products = snap.topProducts.slice(0, 80).map((item) =>
    `${item.name}: ${item.qtySold} unit terjual, omzet ${money(item.revenue)}, laba kotor ${money(item.grossProfit)}${item.hasActualHpp ? '' : ' (HPP belum lengkap)'}`
  ).join('\n');
  const stocks = snap.lowStockItems.map((item) => `${item.name}: stok ${item.stock}, batas minimum ${item.minStock}`).join('\n');
  const payment = snap.paymentBreakdown.map((item) => `${item.label}: ${item.count} transaksi, ${money(item.revenue)}`).join('\n');
  const categories = snap.categoryBreakdown.map((item) => `${item.label}: ${item.count} transaksi, ${money(item.revenue)}`).join('\n');
  const trend = snap.dailyTrend.slice(-30).map((day) => `${day.date}: omzet ${money(day.revenue)}, biaya ${money(day.expense)}, transaksi ${day.transactions}`).join('\n');
  return [
    `Kamu adalah pendamping usaha untuk ${businessName}. Gunakan Bahasa Indonesia semi-formal yang santai, ramah, jelas, dan langsung ke inti. Boleh memakai emoji seperlunya. Jangan mengarang angka; jika data tidak tersedia, katakan dengan jujur.`,
    'JAWABAN: utamakan 2–5 poin singkat, jelaskan dampak dan saran praktis. Hindari tabel Markdown yang lebar.',
    'KONTEKS: angka ringkasan dihitung dari seluruh dataset tersimpan di perangkat. Rincian transaksi mentah tidak dikirim ke layanan AI; yang tersedia di sini adalah agregasi dan analisis usaha.',
    `RINGKASAN ${businessName}: ${snap.totalTransactions} transaksi; omzet ${money(snap.totalRevenue)}; pemasukan lain ${money(snap.otherIncome)}; HPP aktual ${money(snap.totalActualHpp)}; laba kotor ${money(snap.totalGrossProfitActual)}; margin ${formatPercent(snap.grossMarginPercent)}; pengeluaran ${money(snap.totalExpense)}; arus kas bersih ${money(snap.netOperatingCashflow)}; SKU ${snap.totalProductSku}; stok ${snap.totalStockUnits} unit; nilai stok ${money(snap.inventoryAssetValue)}; referensi gaji bulanan ${money(snap.monthlyPayroll)}.`,
    products ? `DAFTAR PRODUK TERATAS (maksimal 80):\n${products}` : 'Belum ada data penjualan produk.',
    stocks ? `STOK MENIPIS:\n${stocks}` : 'Tidak ada produk yang masuk daftar stok menipis.',
    payment ? `METODE PEMBAYARAN:\n${payment}` : '',
    categories ? `KATEGORI PENJUALAN:\n${categories}` : '',
    trend ? `TREN HARIAN TERBARU (maksimal 30 hari):\n${trend}` : '',
  ].filter(Boolean).join('\n\n');
}

function buildOfflineReply(question: string, businessName: string, currency: string, snap: UnifiedBusinessSnapshot): string {
  const q = question.toLocaleLowerCase('id-ID').trim();
  const money = (value: number) => formatFullRupiah(value, currency);
  const compact = (value: number) => formatCompactRupiah(value, currency);
  const now = new Date();
  let periodStart = '';
  let periodEnd = '';
  let periodLabel = '';
  if (/(bulan ini|sebulan ini)/.test(q)) {
    periodStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    periodEnd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    periodLabel = 'bulan ini';
  } else if (/(tahun ini|setahun ini)/.test(q)) {
    periodStart = `${now.getFullYear()}-01-01`;
    periodEnd = `${now.getFullYear()}-12-31`;
    periodLabel = 'tahun ini';
  } else if (/(bulan lalu|bulan kemarin)/.test(q)) {
    const previousMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    periodStart = `${previousMonth.getFullYear()}-${String(previousMonth.getMonth() + 1).padStart(2, '0')}-01`;
    periodEnd = `${previousMonth.getFullYear()}-${String(previousMonth.getMonth() + 1).padStart(2, '0')}-${String(new Date(previousMonth.getFullYear(), previousMonth.getMonth() + 1, 0).getDate()).padStart(2, '0')}`;
    periodLabel = 'bulan lalu';
  } else if (/(30 hari terakhir|30 hari ini)/.test(q)) {
    const start = new Date(now);
    start.setDate(now.getDate() - 29);
    periodStart = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
    periodEnd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    periodLabel = '30 hari terakhir';
  }
  if (periodLabel && /(omzet|laba|untung|profit|pengeluaran|biaya|arus kas|ringkasan|transaksi|penjualan)/.test(q)) {
    const days = snap.dailyTrend.filter((day) => day.date >= periodStart && day.date <= periodEnd);
    if (!days.length) return `Belum ada transaksi bertanggal untuk ${periodLabel}. Coba pilih periode lain atau cek tanggal pada data impor. 🙂`;
    const transactions = days.reduce((sum, day) => sum + day.transactions, 0);
    const revenue = days.reduce((sum, day) => sum + day.revenue, 0);
    const grossProfit = days.reduce((sum, day) => sum + day.grossProfit, 0);
    const expense = days.reduce((sum, day) => sum + day.expense, 0);
    const margin = revenue > 0 ? (grossProfit / revenue) * 100 : 0;
    return `Ringkasan ${periodLabel} 📊\n1. Omzet: **${money(revenue)}**\n2. Transaksi: **${transactions.toLocaleString('id-ID')}**\n3. Laba kotor: **${money(grossProfit)}** (margin ${formatPercent(margin)})\n4. Pengeluaran tercatat: **${money(expense)}**\n5. Arus kas dari omzet dikurangi pengeluaran: **${money(revenue - expense)}**.\n\nCatatan: angka ini hanya menghitung data yang memiliki tanggal transaksi.`;
  }
  if (/^(halo|hai|hi|pagi|siang|sore|malam|tes|test|assalamualaikum|apa kabar)/.test(q)) {
    return `Hai! 👋 Saya siap bantu cek data ${businessName}. Mau lihat omzet, laba, produk terlaris, atau stok?`;
  }
  if (snap.totalTransactions === 0 && snap.totalProductSku === 0 && snap.totalExpense === 0) {
    return `Data ${businessName} masih kosong. 🙂\nCoba impor file di menu **Data & Import** atau catat transaksi lewat Kasir. Setelah ada data, saya bisa bantu membuat ringkasan dan analisis.`;
  }
  if (/(stok|habis|restock|kulakan|sisa barang|persediaan)/.test(q)) {
    if (!snap.lowStockItems.length) return `Kabar baik! ✅ Tidak ada produk dalam daftar stok menipis. Total ada ${snap.totalProductSku} SKU dengan ${snap.totalStockUnits.toLocaleString('id-ID')} unit stok.`;
    return `Ini produk yang perlu kamu cek untuk restock 🛒:\n${snap.lowStockItems.slice(0, 12).map((item, index) => `${index + 1}. **${item.name}** — sisa ${item.stock} unit (batas ${item.minStock})`).join('\n')}\n\nPrioritaskan produk dengan stok paling jauh di bawah batas minimum.`;
  }
  if (/(terlaris|paling laris|produk|barang|penjualan per produk|laku)/.test(q)) {
    const matchingProduct = snap.topProducts.find((item) => q.includes(item.name.toLocaleLowerCase('id-ID')));
    if (matchingProduct) return `Untuk **${matchingProduct.name}** 📦:\n- Terjual: ${matchingProduct.qtySold.toLocaleString('id-ID')} unit\n- Omzet: ${money(matchingProduct.revenue)}\n- Laba kotor: ${matchingProduct.hasActualHpp ? money(matchingProduct.grossProfit) : 'Belum bisa dihitung karena HPP belum lengkap'}.`;
    if (!snap.topProducts.length) return 'Belum ada data penjualan produk yang bisa dianalisis.';
    return `Produk dengan omzet tertinggi 📈:\n${snap.topProducts.slice(0, 8).map((item, index) => `${index + 1}. **${item.name}** — ${item.qtySold.toLocaleString('id-ID')} unit · ${compact(item.revenue)}`).join('\n')}\n\nCoba jaga ketersediaan stok produk-produk ini.`;
  }
  if (/(pengeluaran|biaya|beban|keluar)/.test(q)) {
    return `Total pengeluaran yang tercatat sebesar **${money(snap.totalExpense)}**.\n\nBandingkan pengeluaran ini dengan omzet ${money(snap.totalRevenue)}. Cek rutin biaya yang paling sering muncul supaya margin usaha tetap sehat. 💡`;
  }
  if (/(laba|untung|profit|margin)/.test(q)) {
    return `Ringkasan laba ${businessName} 💰:\n1. Omzet: **${money(snap.totalRevenue)}**\n2. HPP aktual: **${money(snap.totalActualHpp)}**\n3. Laba kotor: **${money(snap.totalGrossProfitActual)}**\n4. Margin kotor: **${formatPercent(snap.grossMarginPercent)}**\n\nCatatan: laba kotor belum dikurangi seluruh biaya operasional.`;
  }
  if (/(transaksi|pembayaran|qris|tunai|transfer|metode bayar)/.test(q)) {
    if (!snap.paymentBreakdown.length) return `Ada ${snap.totalTransactions.toLocaleString('id-ID')} transaksi, tetapi rincian metode pembayaran belum tersedia.`;
    return `Rincian metode pembayaran 💳:\n${snap.paymentBreakdown.map((item) => `- **${item.label}**: ${item.count.toLocaleString('id-ID')} transaksi · ${money(item.revenue)}`).join('\n')}`;
  }
  if (/(tren|perkembangan|harian|ramai|sepi)/.test(q)) {
    const recent = snap.dailyTrend.slice(-7);
    if (!recent.length) return 'Belum ada catatan tanggal yang cukup untuk membaca tren harian.';
    const best = recent.reduce((a, b) => b.revenue > a.revenue ? b : a);
    const average = recent.reduce((sum, day) => sum + day.revenue, 0) / recent.length;
    return `Tren penjualan terbaru 📊:\n- Rata-rata omzet per hari aktif: **${money(average)}**\n- Hari dengan omzet tertinggi: **${best.date}** (${money(best.revenue)})\n- Hari yang dianalisis: ${recent.length}\n\nCoba bandingkan hari ramai dan sepi untuk mengatur stok serta jadwal promosi.`;
  }
  if (/(gaji|karyawan|pegawai)/.test(q)) return `Referensi total gaji bulanan dari data karyawan adalah **${money(snap.monthlyPayroll)}**. Angka ini hanya referensi dari daftar karyawan, belum otomatis mengurangi arus kas transaksi.`;
  return `Ini ringkasan kondisi ${businessName} saat ini 📊:\n1. Omzet: **${money(snap.totalRevenue)}** dari ${snap.totalTransactions.toLocaleString('id-ID')} transaksi.\n2. Laba kotor: **${money(snap.totalGrossProfitActual)}** (margin ${formatPercent(snap.grossMarginPercent)}).\n3. Pengeluaran: **${money(snap.totalExpense)}**.\n4. Arus kas bersih: **${money(snap.netOperatingCashflow)}**.\n5. Produk yang perlu dicek stoknya: ${snap.lowStockItems.length}.\n\nSaran saya: pantau produk terlaris dan stok menipis secara rutin. 🙂`;
}

export function AiAssistantPage() {
  const { savedDatasets, businessProfile, setActivePage } = useApp();
  const currency = businessProfile.currency || 'IDR';
  const apiKey = loadSavedApiKey();
  const providerLabel = getProviderLabel(apiKey);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const snapshot = useMemo(() => buildUnifiedBusinessSnapshot(savedDatasets), [savedDatasets]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, isLoading, input]);

  useEffect(() => {
    if (!isLoading) {
      inputRef.current?.focus();
      const end = inputRef.current?.value.length ?? 0;
      inputRef.current?.setSelectionRange(end, end);
    }
  }, [isLoading, messages.length]);

  const handleSend = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || isLoading) return;
    const now = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const history: ChatTurn[] = messages.map((message) => ({ role: message.sender === 'user' ? 'user' : 'assistant', content: message.text }));
    setMessages((previous) => [...previous, { id: `u_${Date.now()}`, sender: 'user', text, time: now }]);
    setInput('');
    setIsLoading(true);
    try {
      const reply = apiKey.trim()
        ? (await askSmartAi({ apiKey, systemPrompt: buildConciseContext(businessProfile.name, currency, snapshot), history, userQuestion: text })).reply
        : buildOfflineReply(text, businessProfile.name, currency, snapshot);
      setMessages((previous) => [...previous, { id: `a_${Date.now()}`, sender: 'ai', text: reply, time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) }]);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Koneksi AI sedang bermasalah.';
      setMessages((previous) => [...previous, { id: `a_${Date.now()}`, sender: 'ai', text: `${reason}\n\n${buildOfflineReply(text, businessProfile.name, currency, snapshot)}`, time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) }]);
    } finally {
      setIsLoading(false);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  };

  return <div className="max-w-5xl w-full mx-auto flex flex-col gap-3 min-h-[calc(100vh-8.5rem)]">
    <div className="flex items-center justify-between gap-2 px-1">{apiKey ? <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-xs font-semibold"><Wifi size={14} /> Online · {providerLabel}</span> : <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold"><WifiOff size={14} /> Mode offline</span>}
      <div className="flex items-center gap-1.5"><button type="button" onClick={() => setActivePage('pengaturan')} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold"><Settings size={14} className="text-emerald-600" /> {apiKey ? 'Ubah API Key' : 'Atur API Key'}</button>{messages.length > 0 && <button type="button" onClick={() => setMessages([])} className="p-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-500" title="Bersihkan chat"><RotateCcw size={14} /></button>}</div>
    </div>
    <section className="flex-1 min-h-[calc(100vh-12rem)] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 flex flex-col">
      <div ref={scrollRef} className="flex-1 overflow-y-auto space-y-4 pr-2" aria-live="polite">
        {messages.length === 0 ? <div className="min-h-[22rem] h-full flex flex-col items-center justify-center text-center px-4 space-y-4"><span className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300"><MessageCircle size={24} /></span><div><p className="text-base font-semibold">Halo! 👋</p><p className="text-sm text-slate-500 mt-1">Tanya apa saja tentang penjualan, stok, laba, dan kondisi {businessProfile.name}.</p><p className="text-xs text-slate-400 mt-2">Saya menggunakan ringkasan dan analisis dari seluruh dataset tersimpan.</p></div><div className="flex flex-wrap justify-center gap-2">{STARTER_CHIPS.map((chip) => <button key={chip} type="button" onClick={() => void handleSend(chip)} className="px-3.5 py-2 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 border border-slate-200 dark:border-slate-700 text-xs font-medium">{chip}</button>)}</div></div> : messages.map((message) => <div key={message.id} className={`flex flex-col ${message.sender === 'user' ? 'items-end' : 'items-start'}`}><div className={`max-w-[92%] sm:max-w-[82%] rounded-2xl px-4 py-3 ${message.sender === 'user' ? 'bg-emerald-600 text-white text-sm leading-relaxed whitespace-pre-line' : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'}`}>{message.sender === 'user' ? message.text : <FormattedAiMessage text={message.text} />}</div><span className="text-[10px] text-slate-400 mt-1 px-1">{message.time}</span></div>)}
        {isLoading && <div className="inline-flex items-center gap-2 text-xs text-slate-400 px-2"><Loader2 size={14} className="animate-spin text-emerald-600" /> Sedang menyiapkan jawaban...</div>}
        <div aria-hidden="true" />
      </div>
      <form onSubmit={(event) => { event.preventDefault(); void handleSend(input); }} className="flex items-center gap-2.5 pt-4 mt-4 border-t border-slate-100 dark:border-slate-800">
        <input ref={inputRef} autoFocus type="text" value={input} onChange={(event) => setInput(event.target.value)} placeholder="Tulis pertanyaan di sini..." className="flex-1 min-w-0 px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm" />
        <button type="submit" disabled={!input.trim() || isLoading} className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-sm font-semibold"><Send size={15} /><span className="hidden sm:inline">Kirim</span></button>
      </form>
    </section>
  </div>;
}
