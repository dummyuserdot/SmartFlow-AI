import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  apiFetch,
  clearAuthStorage,
  connectSmartFlowSocket,
  getStoredToken,
  getStoredUser,
  type SessionUser,
} from './lib/api';
import { Layout, type PageId } from './components/Layout';
import { LoginPage } from './pages/LoginPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const LiveMonitoringPage = lazy(() => import('./pages/LiveMonitoringPage').then((m) => ({ default: m.LiveMonitoringPage })));
const CamerasPage = lazy(() => import('./pages/CamerasPage').then((m) => ({ default: m.CamerasPage })));
const VideoProcessingPage = lazy(() => import('./pages/VideoProcessingPage').then((m) => ({ default: m.VideoProcessingPage })));
const DetectionsPage = lazy(() => import('./pages/DetectionsPage').then((m) => ({ default: m.DetectionsPage })));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const PredictionPage = lazy(() => import('./pages/PredictionPage').then((m) => ({ default: m.PredictionPage })));
const RiskAnalysisPage = lazy(() => import('./pages/RiskAnalysisPage').then((m) => ({ default: m.RiskAnalysisPage })));
const SignalOptimizationPage = lazy(() => import('./pages/SignalOptimizationPage').then((m) => ({ default: m.SignalOptimizationPage })));
const TrafficMapPage = lazy(() => import('./pages/TrafficMapPage').then((m) => ({ default: m.TrafficMapPage })));
const AlertsPage = lazy(() => import('./pages/AlertsPage').then((m) => ({ default: m.AlertsPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const UsersPage = lazy(() => import('./pages/UsersPage').then((m) => ({ default: m.UsersPage })));
const ProfileSettingsPage = lazy(() => import('./pages/ProfileSettingsPage').then((m) => ({ default: m.ProfileSettingsPage })));
const SystemHealthPage = lazy(() => import('./pages/SystemHealthPage').then((m) => ({ default: m.SystemHealthPage })));

const PageFallback = () => (
  <div className="space-y-4">
    <div className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
    <div className="h-72 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
  </div>
);

export default function App() {
  const [user, setUser] = useState<SessionUser | null>(() => getStoredUser());
  const [checkingAuth, setCheckingAuth] = useState(() => Boolean(getStoredToken()));
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('smartflow_theme');
    return saved === 'light' ? 'light' : 'dark';
  });
  const [openAlertsCount, setOpenAlertsCount] = useState(0);
  const [wsConnected, setWsConnected] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('smartflow_theme', theme);
  }, [theme]);

  useEffect(() => {
    const onUnauth = () => {
      setUser(null);
    };
    window.addEventListener('smartflow:unauthorized', onUnauth);
    return () => window.removeEventListener('smartflow:unauthorized', onUnauth);
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    apiFetch<{ user: SessionUser }>('/api/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => {
        clearAuthStorage();
        setUser(null);
      })
      .finally(() => setCheckingAuth(false));
  }, []);

  const refreshAlertsCount = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch<{ alerts: unknown[] }>('/api/alerts?status=open');
      setOpenAlertsCount(res.alerts.length);
    } catch {
      // Ignore
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    refreshAlertsCount();

    const closeTraffic = connectSmartFlowSocket(
      'traffic',
      () => {
        setRefreshNonce((n) => n + 1);
      },
      setWsConnected
    );
    const closeAlerts = connectSmartFlowSocket('alerts', () => {
      refreshAlertsCount();
      setRefreshNonce((n) => n + 1);
    });

    return () => {
      closeTraffic();
      closeAlerts();
    };
  }, [user, refreshAlertsCount]);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Proceed with local sign-out
    }
    clearAuthStorage();
    setUser(null);
    setActivePage('dashboard');
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B1120] text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }

  if (!user) {
    return (
      <LoginPage
        onSuccess={(u) => {
          setUser(u);
          setActivePage('dashboard');
        }}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />
    );
  }

  const triggerIngestRefresh = () => {
    setRefreshNonce((n) => n + 1);
    refreshAlertsCount();
  };

  return (
    <Layout
      user={user}
      activePage={activePage}
      onNavigate={setActivePage}
      onLogout={handleLogout}
      theme={theme}
      onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      openAlertsCount={openAlertsCount}
      wsConnected={wsConnected}
    >
      <Suspense fallback={<PageFallback />}>
        {activePage === 'dashboard' && <DashboardPage onNavigate={setActivePage} refreshNonce={refreshNonce} />}
        {activePage === 'live' && <LiveMonitoringPage user={user} onIngested={triggerIngestRefresh} />}
        {activePage === 'cameras' && <CamerasPage user={user} />}
        {activePage === 'video-upload' && <VideoProcessingPage user={user} onIngested={triggerIngestRefresh} />}
        {activePage === 'detections' && <DetectionsPage />}
        {activePage === 'analytics' && <AnalyticsPage />}
        {activePage === 'prediction' && <PredictionPage />}
        {activePage === 'risk' && <RiskAnalysisPage />}
        {activePage === 'signals' && <SignalOptimizationPage />}
        {activePage === 'map' && <TrafficMapPage />}
        {activePage === 'alerts' && <AlertsPage user={user} onChanged={refreshAlertsCount} refreshNonce={refreshNonce} />}
        {activePage === 'reports' && <ReportsPage />}
        {activePage === 'users' && user.role === 'admin' && <UsersPage />}
        {activePage === 'settings' && (
          <ProfileSettingsPage
            user={user}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          />
        )}
        {activePage === 'health' && <SystemHealthPage />}
      </Suspense>
    </Layout>
  );
}
