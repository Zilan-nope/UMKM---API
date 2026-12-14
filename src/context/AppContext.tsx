import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  clearAllDatasetsChunked,
  deleteDatasetChunked,
  loadAllDatasetsLight,
  saveDatasetChunked,
  type DatasetRow,
  type SavedDataset,
} from '../lib/datasetStorage';
import type { PageId } from '../types/navigation';

export interface BusinessProfile {
  name: string;
  ownerName: string;
  city: string;
  businessType: string;
  currency: string;
}

interface IncomingDatasetInput {
  id: string;
  name: string;
  category: string;
  rows: DatasetRow[];
  createdAt?: string;
}

interface AppContextValue {
  activePage: PageId;
  setActivePage: (page: PageId) => void;
  businessProfile: BusinessProfile;
  updateBusinessProfile: (patch: Partial<BusinessProfile>) => void;
  setBusinessProfile: (next: BusinessProfile) => void;
  savedDatasets: SavedDataset[];
  saveDataset: (
    dataset: IncomingDatasetInput,
    onProgress?: (percent: number) => void
  ) => Promise<SavedDataset>;
  addDataset: (
    dataset: IncomingDatasetInput,
    onProgress?: (percent: number) => void
  ) => Promise<SavedDataset>;
  upsertDataset: (
    dataset: IncomingDatasetInput,
    onProgress?: (percent: number) => void
  ) => Promise<SavedDataset>;
  removeDataset: (id: string) => Promise<void>;
  deleteDataset: (id: string) => Promise<void>;
  clearDatasets: () => Promise<void>;
  resetAllData: () => Promise<void>;
  refreshDatasets: () => Promise<void>;
  isLoadingDatasets: boolean;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  darkMode: boolean;
  setDarkMode: (dark: boolean) => void;
  toggleDarkMode: () => void;
}

const DEFAULT_PROFILE: BusinessProfile = {
  name: 'Usaha UMKM',
  ownerName: 'Pemilik Usaha',
  city: 'Bandung, Jawa Barat',
  businessType: 'Toko Kelontong / Retail',
  currency: 'IDR',
};

const PROFILE_STORAGE_KEY = 'smart_umkm_business_profile';
const THEME_STORAGE_KEY = 'smart_umkm_dark_mode';

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  // POS menjadi halaman pertama setiap kali aplikasi dibuka.
  const [activePage, setActivePage] = useState<PageId>('kasir');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isLoadingDatasets, setIsLoadingDatasets] = useState(true);
  const [savedDatasets, setSavedDatasets] = useState<SavedDataset[]>([]);

  const [businessProfile, setBusinessProfileState] = useState<BusinessProfile>(() => {
    try {
      const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (raw) {
        return {
          ...DEFAULT_PROFILE,
          ...(JSON.parse(raw) as Partial<BusinessProfile>),
        };
      }
    } catch {
      // Abaikan data profil lokal yang tidak dapat dibaca.
    }
    return DEFAULT_PROFILE;
  });

  const [darkMode, setDarkModeState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (darkMode) document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, String(darkMode));
    } catch {
      // Mode tampilan tetap berfungsi walau localStorage tidak tersedia.
    }
  }, [darkMode]);

  const refreshDatasets = useCallback(async () => {
    const loaded = await loadAllDatasetsLight();
    setSavedDatasets(loaded);
  }, []);

  useEffect(() => {
    let active = true;
    loadAllDatasetsLight()
      .then((loaded) => {
        if (active) setSavedDatasets(loaded);
      })
      .catch(() => {
        // Halaman tetap dapat dibuka; halaman data menampilkan status kosong/error.
      })
      .finally(() => {
        if (active) setIsLoadingDatasets(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const setBusinessProfile = useCallback((next: BusinessProfile) => {
    setBusinessProfileState(next);
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Abaikan kegagalan penyimpanan preferensi.
    }
  }, []);

  const updateBusinessProfile = useCallback((patch: Partial<BusinessProfile>) => {
    setBusinessProfileState((previous) => {
      const merged = { ...previous, ...patch };
      try {
        localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // Abaikan kegagalan penyimpanan preferensi.
      }
      return merged;
    });
  }, []);

  const upsertDataset = useCallback(
    async (
      dataset: IncomingDatasetInput,
      onProgress?: (percent: number) => void
    ): Promise<SavedDataset> => {
      const lightSaved = await saveDatasetChunked(dataset, onProgress);
      setSavedDatasets((previous) => {
        const index = previous.findIndex((item) => item.id === lightSaved.id);
        if (index >= 0) {
          const copy = previous.slice();
          copy[index] = lightSaved;
          return copy;
        }
        return [...previous, lightSaved];
      });
      return lightSaved;
    },
    []
  );

  const removeDataset = useCallback(async (id: string) => {
    await deleteDatasetChunked(id);
    setSavedDatasets((previous) => previous.filter((dataset) => dataset.id !== id));
  }, []);

  const clearDatasets = useCallback(async () => {
    await clearAllDatasetsChunked();
    setSavedDatasets([]);
  }, []);

  const toggleDarkMode = useCallback(() => {
    setDarkModeState((value) => !value);
  }, []);

  return (
    <AppContext.Provider
      value={{
        activePage,
        setActivePage,
        businessProfile,
        updateBusinessProfile,
        setBusinessProfile,
        savedDatasets,
        saveDataset: upsertDataset,
        addDataset: upsertDataset,
        upsertDataset,
        removeDataset,
        deleteDataset: removeDataset,
        clearDatasets,
        resetAllData: clearDatasets,
        refreshDatasets,
        isLoadingDatasets,
        mobileMenuOpen,
        setMobileMenuOpen,
        darkMode,
        setDarkMode: setDarkModeState,
        toggleDarkMode,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp harus digunakan di dalam AppProvider');
  return context;
}
