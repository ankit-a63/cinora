import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { PreferencesProvider, usePreferences } from './contexts/PreferencesContext';
import { CustomCursor } from './components/CustomCursor';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { HomePage } from './pages/HomePage';
import { CreateRoomPage } from './pages/CreateRoomPage';
import { JoinRoomPage } from './pages/JoinRoomPage';
import { WaitingLoungePage } from './pages/WaitingLoungePage';
import { VirtualCinemaPage } from './pages/VirtualCinemaPage';
import { ThemesPage } from './pages/ThemesPage';
import { AboutPage } from './pages/AboutPage';
import { FaqPage } from './pages/FaqPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { SettingsPage } from './pages/SettingsPage';
import { NotFoundPage } from './pages/NotFoundPage';

// Detect hard reload / direct fresh load inside a room or waiting lounge
function isInRoomPath(pathname: string): boolean {
  return pathname.startsWith('/room/') || pathname.startsWith('/lounge/');
}

function isPageReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const entries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (entries.length > 0) {
      return entries[0].type === 'reload';
    }
    return (performance as any).navigation?.type === 1;
  } catch {
    return false;
  }
}

const AppShell: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { clearRooms } = usePreferences();
  const inCinema = location.pathname.startsWith('/room/');

  // Synchronously wipe previous room session on browser refresh or direct /room or /lounge load
  // so nothing from the old room persists and user always starts fresh at Home (/).
  const [shouldResetToHome] = React.useState(() => {
    const reloaded = isPageReload();
    const enteredRoomDirectly = isInRoomPath(window.location.pathname);
    if (reloaded || enteredRoomDirectly) {
      try {
        localStorage.removeItem('cinesync_room_sessions_v1');
        localStorage.removeItem('cinesync_last_room_v1');
      } catch {
        // ignore
      }
      return enteredRoomDirectly;
    }
    return false;
  });

  useEffect(() => {
    if (shouldResetToHome || isPageReload()) {
      clearRooms();
      if (isInRoomPath(window.location.pathname)) {
        navigate('/', { replace: true });
      }
    }
    // Run only once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (shouldResetToHome && isInRoomPath(location.pathname)) {
    return <Navigate to="/" replace />;
  }

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="relative min-h-screen bg-[#07070b] text-zinc-100 flex flex-col">
      <div className="film-grain" aria-hidden="true" />
      <CustomCursor />
      {!inCinema && <Navbar />}
      <div className="flex-1">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/create" element={<CreateRoomPage />} />
          <Route path="/join" element={<JoinRoomPage />} />
          <Route path="/join/:code" element={<JoinRoomPage />} />
          <Route path="/lounge/:code" element={<WaitingLoungePage />} />
          <Route path="/room/:code" element={<VirtualCinemaPage />} />
          <Route path="/themes" element={<ThemesPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/faq" element={<FaqPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/home" element={<Navigate to="/" replace />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </div>
      {!inCinema && <Footer />}
    </div>
  );
};

export function App() {
  return (
    <PreferencesProvider>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </PreferencesProvider>
  );
}

export default App;
