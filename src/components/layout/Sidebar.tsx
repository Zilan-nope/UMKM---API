import {
  BarChart3,
  Bot,
  Database,
  FileText,
  LayoutDashboard,
  Settings,
  Store,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { PageId } from '../../types/navigation';

const NAV_SECTIONS: {
  label: string;
  items: {
    id: PageId;
    label: string;
    description: string;
    icon: typeof LayoutDashboard;
  }[];
}[] = [
  {
    label: 'RUANG KERJA',
    items: [
      {
        id: 'ringkasan',
        label: 'Ringkasan',
        description: 'Kondisi usaha',
        icon: LayoutDashboard,
      },
    ],
  },
  {
    label: 'DATA & WAWASAN',
    items: [
      {
        id: 'analitik',
        label: 'Analitik',
        description: 'Tren dan pola transaksi',
        icon: BarChart3,
      },
      {
        id: 'database',
        label: 'Data & import',
        description: 'File dan catatan usaha',
        icon: Database,
      },
      {
        id: 'laporan',
        label: 'Laporan keuangan',
        description: 'Rekap dan pembukuan',
        icon: FileText,
      },
    ],
  },
  {
    label: 'PENDAMPING',
    items: [
      {
        id: 'ai',
        label: 'Asisten usaha',
        description: 'Tanya data usaha',
        icon: Bot,
      },
    ],
  },
];

export function Sidebar() {
  const {
    activePage,
    setActivePage,
    businessProfile,
    mobileMenuOpen,
    setMobileMenuOpen,
  } = useApp();

  const closeMobileMenu = () => setMobileMenuOpen(false);

  const selectPage = (page: PageId) => {
    setActivePage(page);
    closeMobileMenu();
  };

  const businessInitial = (businessProfile.name || 'U').trim().charAt(0).toUpperCase();

  return (
    <>
      <button
        type="button"
        className={`umkm-sidebar-backdrop ${mobileMenuOpen ? 'is-visible' : ''}`}
        onClick={closeMobileMenu}
        aria-label="Tutup navigasi"
        tabIndex={mobileMenuOpen ? 0 : -1}
      />

      <aside className={`umkm-sidebar ${mobileMenuOpen ? 'is-open' : ''}`} aria-label="Navigasi utama">
        <div className="umkm-sidebar-header">
          <div className="umkm-brand-lockup">
            <span className="umkm-brand-mark" aria-hidden="true">
              <Store size={18} strokeWidth={2.1} />
            </span>
            <span className="umkm-brand-wordmark">
              <strong>Smart<span>UMKM</span></strong>
              <small>Dashboard pengelolaan usaha</small>
            </span>
          </div>
          <button
            type="button"
            className="umkm-sidebar-close"
            onClick={closeMobileMenu}
            aria-label="Tutup menu"
          >
            <X size={19} />
          </button>
        </div>

        <div className="umkm-sidebar-business">
          <span className="umkm-business-avatar">{businessInitial}</span>
          <span className="umkm-business-copy">
            <strong>{businessProfile.name || 'Usaha Anda'}</strong>
            <small>{businessProfile.city || 'Lokasi belum diatur'}</small>
          </span>
          <span className="umkm-business-status" title="Profil usaha aktif" />
        </div>

        <nav className="umkm-sidebar-nav">
          {NAV_SECTIONS.map((section) => (
            <div className="umkm-nav-section" key={section.label}>
              <p className="umkm-nav-section-label">{section.label}</p>
              <div className="umkm-nav-items">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activePage === item.id;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`umkm-nav-item ${isActive ? 'is-active' : ''}`}
                      onClick={() => selectPage(item.id)}
                      aria-current={isActive ? 'page' : undefined}
                    >
                      <span className="umkm-nav-icon">
                        <Icon size={18} strokeWidth={isActive ? 2.15 : 1.85} />
                      </span>
                      <span className="umkm-nav-labels">
                        <strong>{item.label}</strong>
                        <small>{item.description}</small>
                      </span>
                      {isActive && <span className="umkm-nav-active-mark" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="umkm-sidebar-footer">
          <div className="umkm-local-note">
            <span className="umkm-local-note-icon"><Database size={15} /></span>
            <span>
              <strong>Data tersimpan lokal</strong>
              <small>Data utama ada di perangkat ini.</small>
            </span>
          </div>

          <button
            type="button"
            className={`umkm-settings-link ${activePage === 'pengaturan' ? 'is-active' : ''}`}
            onClick={() => selectPage('pengaturan')}
            aria-current={activePage === 'pengaturan' ? 'page' : undefined}
          >
            <Settings size={18} strokeWidth={1.9} />
            <span>Pengaturan</span>
          </button>
          <p className="umkm-sidebar-version">UMKM+ · Dashboard usaha</p>
        </div>
      </aside>
    </>
  );
}

export default Sidebar;