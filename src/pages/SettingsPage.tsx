import {
  AlertCircle,
  CheckCircle2,
  Database,
  HardDrive,
  KeyRound,
  Loader2,
  Moon,
  Save,
  Store,
  Sun,
  Trash2,
  Wifi,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useApp } from '../context/AppContext';
import { askSmartAi, getProviderLabel, loadSavedApiKey, saveApiKeyToStorage } from '../lib/aiProviders';

export function SettingsPage() {
  const app = useApp();
  const { businessProfile, savedDatasets } = app;
  const [name, setName] = useState(businessProfile.name || '');
  const [ownerName, setOwnerName] = useState(businessProfile.ownerName || '');
  const [city, setCity] = useState(businessProfile.city || '');
  const [businessType, setBusinessType] = useState(businessProfile.businessType || 'Toko Kelontong / Retail');
  const [currency, setCurrency] = useState(businessProfile.currency || 'IDR');
  const [profileSaved, setProfileSaved] = useState(false);
  const [apiKey, setApiKey] = useState(() => loadSavedApiKey());
  const [isTestingKey, setIsTestingKey] = useState(false);
  const [apiFeedback, setApiFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const detectedProvider = getProviderLabel(apiKey);
  const datasetRows = useMemo(() => savedDatasets.reduce((sum, dataset) => sum + (dataset.rowCount || dataset.rows.length), 0), [savedDatasets]);

  const handleSaveProfile = (event: FormEvent) => {
    event.preventDefault();
    app.updateBusinessProfile({ name: name.trim() || 'Usaha UMKM', ownerName: ownerName.trim(), city: city.trim(), businessType, currency });
    setProfileSaved(true);
    window.setTimeout(() => setProfileSaved(false), 2200);
  };

  const handleSaveApiKey = (event: FormEvent) => {
    event.preventDefault();
    saveApiKeyToStorage(apiKey);
    setApiFeedback({ ok: true, text: apiKey.trim() ? `API Key ${detectedProvider} tersimpan dan aktif di Asisten Usaha.` : 'API Key dikosongkan. Asisten Usaha berjalan dalam mode offline.' });
  };

  const handleTestApiKey = async () => {
    if (!apiKey.trim()) { setApiFeedback({ ok: false, text: 'Masukkan API Key terlebih dahulu.' }); return; }
    setIsTestingKey(true); setApiFeedback(null);
    try {
      const result = await askSmartAi({ apiKey: apiKey.trim(), systemPrompt: 'Jawab singkat maksimal 6 kata.', history: [], userQuestion: 'Balas: Koneksi AI berhasil!' });
      saveApiKeyToStorage(apiKey.trim());
      setApiFeedback({ ok: true, text: `Berhasil terhubung ke ${result.providerLabel}.` });
    } catch (error) {
      setApiFeedback({ ok: false, text: error instanceof Error ? error.message : 'Koneksi ke server AI gagal.' });
    } finally { setIsTestingKey(false); }
  };

  const handleResetDatabase = async () => {
    if (!window.confirm('Hapus seluruh data transaksi dan produk yang tersimpan di perangkat ini? Tindakan ini tidak bisa dibatalkan.')) return;
    await app.resetAllData();
  };

  return <div className="max-w-3xl mx-auto space-y-5">
    <form onSubmit={handleSaveProfile} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
      <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-3"><Store className="w-5 h-5 text-emerald-600" /><div><h2 className="font-bold text-sm sm:text-base">Profil usaha</h2><p className="text-xs text-slate-500">Identitas usaha di dashboard, laporan, dan konteks AI.</p></div></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="text-xs font-bold">Nama toko / usaha<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nama usaha" className="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm" /></label>
        <label className="text-xs font-bold">Nama pemilik<input value={ownerName} onChange={(event) => setOwnerName(event.target.value)} placeholder="Nama pemilik" className="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm" /></label>
        <label className="text-xs font-bold">Kota / kabupaten<input value={city} onChange={(event) => setCity(event.target.value)} placeholder="Kota" className="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm" /></label>
        <label className="text-xs font-bold">Jenis usaha<select value={businessType} onChange={(event) => setBusinessType(event.target.value)} className="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"><option>Toko Kelontong / Retail</option><option>Minimarket / Midimarket</option><option>Kuliner / Warung Makan</option><option>Grosir & Agen Sembako</option><option>Jasa & Lainnya</option></select></label>
        <label className="text-xs font-bold">Mata uang<select value={currency} onChange={(event) => setCurrency(event.target.value)} className="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"><option value="IDR">IDR (Rupiah)</option><option value="USD">USD ($)</option><option value="MYR">MYR (RM)</option></select></label>
      </div>
      <div className="flex items-center justify-between gap-3"><span className="text-xs text-emerald-600">{profileSaved ? <><CheckCircle2 size={14} className="inline mr-1" />Profil tersimpan.</> : ''}</span><button type="submit" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold"><Save size={15} /> Simpan profil</button></div>
    </form>

    <form onSubmit={handleSaveApiKey} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3"><div className="flex items-center gap-2.5"><KeyRound className="w-5 h-5 text-emerald-600" /><div><h2 className="font-bold text-sm sm:text-base">Koneksi AI online</h2><p className="text-xs text-slate-500">Groq, OpenRouter, Cerebras, Hugging Face, Gemini, atau OpenAI.</p></div></div><span className="text-xs font-bold text-emerald-600">{detectedProvider}</span></div>
      <input type="password" value={apiKey} onChange={(event) => { setApiKey(event.target.value); setApiFeedback(null); }} placeholder="Tempel API Key di sini" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm" />
      {apiFeedback && <div className={`p-3 rounded-xl text-xs flex gap-2 ${apiFeedback.ok ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300' : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'}`}>{apiFeedback.ok ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}<span>{apiFeedback.text}</span></div>}
      <div className="flex justify-end gap-2"><button type="button" disabled={isTestingKey || !apiKey.trim()} onClick={() => void handleTestApiKey()} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-40">{isTestingKey ? <Loader2 size={14} className="animate-spin" /> : <Wifi size={14} />} Tes koneksi</button><button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"><Save size={14} /> Simpan API Key</button></div>
    </form>

    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-3">
      <div className="flex items-center gap-2.5"><HardDrive className="w-5 h-5 text-emerald-600" /><div><h2 className="font-bold text-sm sm:text-base">Penyimpanan data lokal</h2><p className="text-xs text-slate-500">Informasi penyimpanan aplikasi ini.</p></div></div>
      <div className="grid grid-cols-2 gap-3"><div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3"><p className="text-[11px] text-slate-500">Dataset tersimpan</p><p className="text-lg font-extrabold mt-1">{savedDatasets.length.toLocaleString('id-ID')}</p></div><div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3"><p className="text-[11px] text-slate-500">Total baris data</p><p className="text-lg font-extrabold mt-1">{datasetRows.toLocaleString('id-ID')}</p></div></div>
      <div className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300"><Database size={15} className="shrink-0 mt-0.5 text-emerald-600" /><p>Data transaksi dan file impor disimpan di perangkat ini menggunakan IndexedDB. Fitur utama tetap bisa digunakan tanpa internet. Menghapus data browser atau reset aplikasi dapat menghapus data lokal, jadi lakukan ekspor cadangan secara berkala.</p></div>
    </section>

    <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center justify-between gap-3"><div><h3 className="font-bold text-sm">Tampilan antarmuka</h3><p className="text-xs text-slate-500 mt-1">Mode terang atau gelap</p></div><button type="button" onClick={app.toggleDarkMode} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold">{app.darkMode ? <><Sun size={15} /> Mode terang</> : <><Moon size={15} /> Mode gelap</>}</button></div>
      <div className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 p-5 flex items-center justify-between gap-3"><div><h3 className="font-bold text-sm text-rose-600">Reset database lokal</h3><p className="text-xs text-slate-500 mt-1">Hapus semua dataset dari perangkat.</p></div><button type="button" onClick={() => void handleResetDatabase()} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 text-xs font-bold"><Trash2 size={14} /> Hapus data</button></div>
    </section>
  </div>;
}
