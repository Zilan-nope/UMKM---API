import './styles/umkm-refresh.css';
import './styles/sidebar-auto-hide.css';
import { Database, Menu, Moon, Plus, Sun } from 'lucide-react';
import { Sidebar } from './components/layout/Sidebar';
import { AppProvider, useApp } from './context/AppContext';
import { AiAssistantPage } from './pages/AiAssistantPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { DatabasePage } from './pages/DatabasePage';
import { KasirPage } from './pages/KasirPage';
import { OverviewPage } from './pages/OverviewPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import type { PageId } from './types/navigation';

const PAGE_META: Record<PageId, { title: string; subtitle: string }> = {
  kasir: {
    title: 'Kasir',
    subtitle: 'Buat transaksi, terima pembayaran, dan cetak struk.',
  },
  ringkasan: {
    title: 'Ringkasan usaha',
    subtitle: 'Gambaran kondisi penjualan, laba, stok, dan arus kas.',
  },
  analitik: {
    title: 'Analitik usaha',
    subtitle: 'Telusuri tren penjualan dan pola transaksi dari waktu ke waktu.',
  },
  database: {
    title: 'Data & import',
    subtitle: 'Kelola sumber data dan catatan usaha dalam satu tempat.',
  },
  laporan: {
    title: 'Laporan keuangan',
    subtitle: 'Tinjau hasil usaha dan siapkan laporan pembukuan.',
  },
  ai: {
    title: 'Asisten usaha',
    subtitle: 'Ajukan pertanyaan berdasarkan data usaha yang tersimpan.',
  },
  pengaturan: {
    title: 'Pengaturan',
    subtitle: 'Atur profil usaha, koneksi AI, dan preferensi aplikasi.',
  },
};

function AppShell() {
  const {
    activePage,
    setActivePage,
    setMobileMenuOpen,
    mobileMenuOpen,
    businessProfile,
    darkMode,
    toggleDarkMode,
  } = useApp();

  const meta = PAGE_META[activePage] ?? PAGE_META.kasir;
  const today = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  return (
    <div className="umkm-app-shell">
      <Sidebar />
      <div className="umkm-workspace">
        <header className="umkm-topbar">
          <div className="umkm-topbar-inner">
            <div className="umkm-topbar-heading">
              <button
                type="button"
                className="umkm-mobile-toggle"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Buka navigasi"
                aria-expanded={mobileMenuOpen}
              >
                <Menu size={20} />
              </button>
              <div className="umkm-topbar-copy">
                <span className="umkm-topbar-context">{businessProfile.name || 'Usaha Anda'}</span>
                <span className="umkm-topbar-current">{meta.title}</span>
              </div>
            </div>
            <div className="umkm-topbar-actions">
              <div className="umkm-storage-indicator" title="Data utama disimpan di perangkat ini">
                <Database size={15} strokeWidth={1.9} />
                <span>Data lokal</span>
              </div>
              <span className="umkm-topbar-date">{today}</span>
              <button
                type="button"
                className="umkm-icon-button"
                onClick={toggleDarkMode}
                aria-label={darkMode ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
                title={darkMode ? 'Mode terang' : 'Mode gelap'}
              >
                {darkMode ? <Sun size={18} /> : <Moon size={18} />}
              </button>
              <button
                type="button"
                className="umkm-primary-button"
                onClick={() => setActivePage(activePage === 'kasir' ? 'database' : 'kasir')}
                title={activePage === 'kasir' ? 'Tambah data usaha' : 'Buka kasir'}
              >
                <Plus size={17} strokeWidth={2.2} />
                <span>{activePage === 'kasir' ? 'Tambah data' : 'Buka kasir'}</span>
              </button>
            </div>
          </div>
        </header>
        <main className="umkm-main">
          {activePage !== 'kasir' && (
            <div className="umkm-page-intro">
              <div>
                <p className="umkm-page-kicker">
                  {businessProfile.businessType || 'Usaha'}
                  {businessProfile.city ? ` · ${businessProfile.city}` : ''}
                </p>
                <h1>{meta.title}</h1>
                <p className="umkm-page-subtitle">{meta.subtitle}</p>
              </div>
              <span className="umkm-page-date-mobile">{today}</span>
            </div>
          )}
          <section className="umkm-page-content" key={activePage}>
            {activePage === 'kasir' && <KasirPage />}
            {activePage === 'ringkasan' && <OverviewPage />}
            {activePage === 'analitik' && <AnalyticsPage />}
            {activePage === 'database' && <DatabasePage />}
            {activePage === 'laporan' && <ReportsPage />}
            {activePage === 'ai' && <AiAssistantPage />}
            {activePage === 'pengaturan' && <SettingsPage />}
          </section>
        </main>
      </div>
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}

export default App;
