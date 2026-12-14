import { useEffect, useState, type ReactNode } from 'react';
import {
  LayoutGrid,
  PlusSquare,
  FileText,
  Inbox,
  Users,
  MessageSquare,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import type { AppTab } from '../types';

interface ShellProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  openInboxCount: number;
  staffEmail: string;
  onSignOut: () => void;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string; icon: typeof LayoutGrid }> = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'create', label: 'New post', icon: PlusSquare },
  { id: 'posts', label: 'Posts', icon: FileText },
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'contacts', label: 'Contacts', icon: Users },
  { id: 'messages', label: 'Messages', icon: MessageSquare },
];

export function Shell({
  activeTab,
  onSelectTab,
  openInboxCount,
  staffEmail,
  onSignOut,
  children,
}: ShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const activeLabel = NAV_ITEMS.find((item) => item.id === activeTab)?.label || 'Overview';

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    document.body.style.overflow = drawerOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [drawerOpen]);

  function handleNavClick(tab: AppTab) {
    onSelectTab(tab);
    setDrawerOpen(false);
  }

  return (
    <div className="min-h-[100dvh] flex flex-col lg:flex-row bg-[#f4f6f5] text-[#14201b]">
      {/* Mobile top bar (< lg) */}
      <header className="lg:hidden sticky top-0 z-20 h-14 bg-[#0b3d2e] text-white px-3 flex items-center gap-3 shadow-sm">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open navigation menu"
          aria-expanded={drawerOpen}
          aria-controls="civic-sidebar"
          className="w-11 h-11 rounded-xl border border-white/30 bg-white/10 grid place-items-center shrink-0 hover:bg-white/20 transition-colors"
        >
          <Menu className="w-6 h-6" aria-hidden="true" />
        </button>

        <div className="min-w-0 flex-1">
          <div className="font-display font-bold text-lg leading-tight truncate">
            CivicConnect
          </div>
          <div className="text-xs text-white/80 leading-tight truncate">
            {activeLabel}
          </div>
        </div>

        {openInboxCount > 0 && (
          <button
            type="button"
            onClick={() => handleNavClick('inbox')}
            className="min-h-[36px] px-3 py-1 rounded-full bg-[#c9992f] text-[#241a02] text-xs font-extrabold tabular-nums shrink-0 whitespace-nowrap"
          >
            {openInboxCount} open
          </button>
        )}
      </header>

      {/* Mobile drawer backdrop */}
      {drawerOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden fixed inset-0 z-30 bg-black/50 backdrop-blur-[1px]"
        />
      )}

      {/* Sidebar (fixed drawer on < lg, sticky sidebar on lg+) */}
      <aside
        id="civic-sidebar"
        aria-label="Main navigation"
        className={`fixed lg:sticky top-0 left-0 z-40 h-[100dvh] w-[264px] max-w-[84vw] lg:w-[236px] bg-[#0b3d2e] text-white flex flex-col px-3 py-5 transition-transform duration-200 ease-out shrink-0 ${
          drawerOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex items-center gap-2.5 px-2 pb-5">
          <div className="w-9 h-9 rounded-full bg-[#f6ecd2] border-2 border-[#c9992f] text-[#0b3d2e] grid place-items-center font-display font-bold text-lg shrink-0">
            M
          </div>
          <span className="font-display font-bold text-lg tracking-tight truncate">
            CivicConnect
          </span>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden ml-auto w-11 h-11 rounded-xl border border-white/25 bg-white/10 grid place-items-center shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-[15px] transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white/20 text-white font-bold'
                    : 'text-white/80 hover:bg-white/10 hover:text-white font-medium'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
                {item.id === 'inbox' && openInboxCount > 0 && (
                  <span className="ml-auto bg-[#c9992f] text-[#241a02] rounded-full text-xs font-extrabold px-2 py-0.5 tabular-nums">
                    {openInboxCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="pt-4 mt-4 border-t border-white/15 space-y-2">
          {staffEmail && (
            <div className="px-3 text-xs text-white/70 truncate" title={staffEmail}>
              {staffEmail}
            </div>
          )}
          <button
            type="button"
            onClick={onSignOut}
            className="w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-[15px] text-white/85 hover:bg-white/10 hover:text-white font-medium transition-colors cursor-pointer"
          >
            <LogOut className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 min-w-0 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
        <div className="max-w-[1060px] mx-auto">{children}</div>
      </main>
    </div>
  );
}
