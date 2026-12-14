import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Camera,
  Cpu,
  FileText,
  Film,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Moon,
  ScanSearch,
  Settings,
  ShieldAlert,
  Sliders,
  Sun,
  TrendingUp,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { SessionUser } from '../lib/api';

export type PageId =
  | 'dashboard'
  | 'live'
  | 'cameras'
  | 'video-upload'
  | 'detections'
  | 'analytics'
  | 'prediction'
  | 'risk'
  | 'signals'
  | 'map'
  | 'alerts'
  | 'reports'
  | 'users'
  | 'settings'
  | 'health';

interface NavItem {
  id: PageId;
  label: string;
  section: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Main Dashboard', section: 'Operations', icon: LayoutDashboard },
  { id: 'live', label: 'Live Monitoring', section: 'Operations', icon: Video },
  { id: 'cameras', label: 'Camera Management', section: 'Operations', icon: Camera },
  { id: 'video-upload', label: 'Video Processing', section: 'Operations', icon: Film },
  { id: 'detections', label: 'Detection Results', section: 'AI & Analytics', icon: ScanSearch },
  { id: 'analytics', label: 'Traffic Analytics', section: 'AI & Analytics', icon: BarChart3 },
  { id: 'prediction', label: 'Congestion Prediction', section: 'AI & Analytics', icon: TrendingUp },
  { id: 'risk', label: 'Risk Analysis', section: 'Optimization & Safety', icon: ShieldAlert },
  { id: 'signals', label: 'Signal Optimization', section: 'Optimization & Safety', icon: Sliders },
  { id: 'map', label: 'Traffic Map', section: 'Optimization & Safety', icon: MapPin },
  { id: 'alerts', label: 'Alerts Center', section: 'Optimization & Safety', icon: AlertTriangle },
  { id: 'reports', label: 'Reports & Export', section: 'Administration', icon: FileText },
  { id: 'users', label: 'User Management', section: 'Administration', icon: Users, adminOnly: true },
  { id: 'settings', label: 'Profile & Settings', section: 'Administration', icon: Settings },
  { id: 'health', label: 'System Health', section: 'Administration', icon: Cpu },
];

interface LayoutProps {
  user: SessionUser;
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  onLogout: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  openAlertsCount: number;
  wsConnected: boolean;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  user,
  activePage,
  onNavigate,
  onLogout,
  theme,
  onToggleTheme,
  openAlertsCount,
  wsConnected,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || user.role === 'admin');
  const sections = Array.from(new Set(visibleItems.map((i) => i.section)));
  const activeItem = NAV_ITEMS.find((i) => i.id === activePage) || NAV_ITEMS[0];

  const handleSelect = (id: PageId) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const renderSidebarContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-white dark:bg-[#0F172A] border-r border-slate-200 dark:border-slate-800">
      <div className="flex h-14 items-center justify-between px-5 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Activity className="w-5 h-5 text-blue-600 dark:text-cyan-400 shrink-0" />
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            SmartFlow AI
          </span>
        </div>
        {isMobile && (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="p-2 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <nav aria-label={isMobile ? 'Mobile navigation' : 'Primary navigation'} className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {sections.map((section) => (
          <div key={section}>
            <div className="px-3 mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              {section}
            </div>
            <div className="space-y-0.5">
              {visibleItems
                .filter((i) => i.section === section)
                .map((item) => {
                  const Icon = item.icon;
                  const active = activePage === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelect(item.id)}
                      className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-cyan-300'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0 truncate">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.id === 'alerts' && openAlertsCount > 0 && (
                        <span className="font-mono tabular-nums text-xs font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                          {openAlertsCount}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 space-y-1 shrink-0">
        <div className="font-medium text-slate-900 dark:text-slate-200 truncate">{user.fullName}</div>
        <div className="flex items-center gap-1.5 truncate">
          <span className="capitalize">{user.role}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{user.email}</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[85vw] h-full">{renderSidebarContent(true)}</aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {activeItem.section}
              </span>
              <span className="hidden sm:inline text-slate-400 dark:text-slate-600" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeItem.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div
              className="hidden md:flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap"
              title="Real-time WebSocket stream status"
            >
              <span
                className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-500' : 'bg-slate-400'}`}
                aria-hidden="true"
              />
              <span>{wsConnected ? 'Stream Connected' : 'Stream Offline'}</span>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              aria-label={`Open alerts center (${openAlertsCount} unresolved)`}
              className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Bell className="w-4 h-4" />
              {openAlertsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded bg-red-600 text-white text-[10px] font-mono font-semibold flex items-center justify-center">
                  {openAlertsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
