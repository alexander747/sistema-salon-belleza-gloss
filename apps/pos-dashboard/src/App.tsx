import React, { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import { ThemeProvider, useThemeMode } from './context/ThemeContext';
import Toaster from './components/Toaster.js';
import GlobalLoadingBar from './components/GlobalLoadingBar.js';
// Route-level code splitting: without it, recharts + the 5.9k-line Finanzas
// page were downloaded before the user even logged in.
const LoginPage = lazy(() => import('./pages/LoginPage.js'));
const DashboardPage = lazy(() => import('./pages/DashboardPage.js'));
const AgendaPage = lazy(() => import('./pages/AgendaPage.js'));
const ServiciosPage = lazy(() => import('./pages/ServiciosPage.js'));
const ProductosPage = lazy(() => import('./pages/ProductosPage.js'));
const CategoriasPage = lazy(() => import('./pages/CategoriasPage.js'));
const ClientesPage = lazy(() => import('./pages/ClientesPage.js'));
const EmpleadasPage = lazy(() => import('./pages/EmpleadasPage.js'));
const FinanzasPage = lazy(() => import('./pages/FinanzasPage.js'));
const VentasPage = lazy(() => import('./pages/VentasPage.js'));
const PrestamosPage = lazy(() => import('./pages/PrestamosPage.js'));
const HorariosPage = lazy(() => import('./pages/HorariosPage.js'));
const SettingsPage = lazy(() => import('./pages/SettingsPage.js'));
import ProtectedRoute from './components/ProtectedRoute.js';
import LuxeLayout from './components/LuxeLayout.js';
import api from './services/api.js';
import { resolveRouteGuard } from './utils/roles.js';

/* ── Types ── */

interface SalonInfo {
  id: number;
  nombre: string;
  logoUrl: string | null;
  colorPrimario: string | null;
  colorSecundario: string | null;
  colorDominante: string | null;
  tema: string | null;
}

interface UserWithSalon {
  id: number;
  nombre: string;
  email: string;
  rol: number;
  salonId: number;
  activo: boolean;
  salon: SalonInfo | null;
}

/* ── Wrapper: provides LuxeLayout with auth state ── */

const ProtectedLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { setBranding } = useThemeMode();
  const [user, setUser] = useState<UserWithSalon | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/auth/me')
      .then(({ data }) => setUser(data))
      .catch(() => navigate('/login'))
      .finally(() => setLoading(false));
  }, [navigate]);

  // Settings saves the salon, then asks the shell to refresh so the sidebar
  // name/logo update without a full page reload.
  useEffect(() => {
    const refreshMe = () => {
      api
        .get('/auth/me')
        .then(({ data }) => setUser(data))
        .catch(() => undefined);
    };
    window.addEventListener('salon-updated', refreshMe);
    return () => window.removeEventListener('salon-updated', refreshMe);
  }, []);

  // White-label: the salon's colors drive MUI and the CSS variables.
  useEffect(() => {
    if (user?.salon) {
      setBranding({
        colorPrimario: user.salon.colorPrimario,
        colorSecundario: user.salon.colorSecundario,
        colorDominante: user.salon.colorDominante,
      });
    }
  }, [user, setBranding]);

  // Route guard por rol: un rol sin permiso para la página actual es
  // redirigido al Dashboard (matriz en src/utils/roles.ts).
  useEffect(() => {
    if (loading || !user) return;
    const target = resolveRouteGuard(user.rol, location.pathname);
    if (target) {
      navigate(target, { replace: true });
    }
  }, [user, loading, location.pathname, navigate]);

  const handleLogout = () => {
    // Best-effort server-side revocation: local cleanup must happen even if the
    // network call fails (otherwise the user stays stuck in a dead session).
    void api.post('/auth/logout').catch(() => undefined);
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('xSalonId');
    setBranding({});
    navigate('/login');
  };

  return (
    <LuxeLayout
      user={user}
      onLogout={handleLogout}
      loading={loading}
    />
  );
};

/* ── Routes ── */

const RouteFallback: React.FC = () => (
  <div
    style={{
      minHeight: '60vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: 'var(--text-secondary)',
      fontFamily: "'DM Sans', sans-serif",
      fontSize: '0.875rem',
    }}
    role="status"
    aria-live="polite"
  >
    Cargando…
  </div>
);

const App: React.FC = () => {
  return (
    <ThemeProvider>
      <GlobalLoadingBar />
      <Toaster />
      <BrowserRouter>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<ProtectedRoute />}>
              <Route element={<ProtectedLayout />}>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/agenda" element={<AgendaPage />} />
                <Route path="/servicios" element={<ServiciosPage />} />
                <Route path="/productos" element={<ProductosPage />} />
                <Route path="/categorias" element={<CategoriasPage />} />
                <Route path="/clientes" element={<ClientesPage />} />
                <Route path="/empleadas" element={<EmpleadasPage />} />
                <Route path="/ventas" element={<VentasPage />} />
                <Route path="/finanzas" element={<FinanzasPage />} />
                <Route path="/prestamos" element={<PrestamosPage />} />
                <Route path="/horarios" element={<HorariosPage />} />
                <Route path="/ajustes" element={<SettingsPage />} />
              </Route>
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
    </ThemeProvider>
  );
};

export default App;
