import { uiText } from '../uiText';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  BadgeIndianRupee, BarChart3 as BarChartIcon, Bell, Building2, CalendarClock, Gift, Home, Languages, LayoutDashboard, LogOut, MapPin, Menu, Moon, MoreHorizontal,
  PieChart, Plus, ReceiptText, Settings2, ShoppingBag, Sun, UserCog, Users, Volume2, VolumeX, X, MessageSquare, Search, QrCode, ImagePlus, Ticket,
} from 'lucide-react';
import { apiFetch } from '../api';
import { useToast } from '../toast';
import {
  classifyMerchantAlert,
  isVoiceAlertsEnabled,
  setVoiceAlertsEnabled,
  setupMerchantAudioUnlock,
  triggerMerchantAlertAudio,
} from '../merchantAlertAudio';
import type { UserProfile } from '../types';
import '../field-shell.css';
import '../field-footer.css';
import { FieldSignOutContext } from './FieldSignOutContext';
import { useAppTheme } from '../useAppTheme';
import '../merchant-shell-fixes.css';

const adminNav = [
  ['/admin/privacy-requests', 'Privacy Requests', UserCog],
  ['/admin/app-updates', 'App Updates', Settings2],
  ['/dashboard', 'nav.dashboard', LayoutDashboard],
  ['/merchants', 'nav.merchants', Building2],
  ['/shop-coupons', 'Shop Coupons', Ticket],
  ['/reward-settings', 'Reward Settings', Settings2],
  ['/admin/banners', 'Ad Banners', ImagePlus],
  ['/admin/customer-ui', 'Customer UI Editor', Settings2],
  ['/admin/notifications', 'Push Notifications', Bell],
  ['/admin/whatsapp-inbox', 'WhatsApp Inbox', MessageSquare],
  ['/qr-common', 'QR Common', QrCode],
  ['/customers', 'nav.customers', Users],
  ['/admin/counter-staff', 'Counter Staff', UserCog],
  ['/field-managers', 'Field Managers', UserCog],
  ['/admin/digital-marketing', 'Digital Marketing', UserCog],
  ['/expense-staff', 'Staffs', UserCog],
  ['/orders', 'Reports', BarChartIcon],
  ['/feedback', 'Feedback & Reviews', MessageSquare],
] as const;

const merchantNav = [
  ['/counter-staff', 'Counter Staff', UserCog],
  ['/expiry-reminders', 'Renewal & Expiry', CalendarClock],
  ['/dashboard', 'nav.dashboard', LayoutDashboard],
  ['/add-customer', 'nav.addBuyer', Plus],
  ['/orders', 'nav.orders', ReceiptText],
  ['/customer-orders', 'Customer orders', ShoppingBag],
  ['/shop-chats', 'Customer Chat', MessageSquare],
  ['/salon-bookings', 'Salon Bookings', CalendarClock],
  ['/shop-coupons', 'Redeem Coupon', Ticket],
  ['/customers', 'nav.customers', Users],
  ['/rewards', 'nav.rewards', Gift],
  ['/offers', 'nav.offers', BadgeIndianRupee],
  ['/more', 'Business & Settings', PieChart],
  ['/feedback', 'Feedback & Reviews', MessageSquare],
] as const;
const fieldNav = [
  ['/expenses', 'Work expenses', ReceiptText],
  ['/field?section=attendance', 'Attendance', Home],
  ['/field?section=home', 'Home', Home],
  ['/field?section=onboarding', 'Onboard Merchant', ShoppingBag],
  ['/field?section=directory', 'All Merchants', Building2],
  ['/field?section=visits', 'Visits & Check-in', MapPin],
  ['/field?section=routes', 'Routes', MapPin],
  ['/field?section=mapper', 'Merchant Mapper', MapPin],
  ['/field?section=shop-tracking', 'Shop Visit Tracking', MapPin],
  ['/field?section=profile', 'My Profile', UserCog],
] as const;

export function Layout({ user, onLogout, children }: { user: UserProfile; onLogout: () => void; children: ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const { theme, toggleTheme } = useAppTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [voiceAlerts, setVoiceAlerts] = useState<boolean>(() => isVoiceAlertsEnabled());
  const seenNotifsRef = useRef<Set<string>>(new Set());
  const initializedNotifsRef = useRef(false);
  const [fieldSearch, setFieldSearch] = useState('');
  const { t, i18n } = useTranslation();
  const status = useQuery({
    queryKey: ['status'],
    queryFn: ({ signal }) => apiFetch<{ supabase: boolean; resend: boolean; whatsapp: boolean }>('/api/status', { signal }),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const waUnread = useQuery({
    queryKey: ['wa-inbox-unread'],
    queryFn: ({ signal }) => apiFetch<{ unreadConversations: number; unreadMessages: number }>('/api/admin/whatsapp-inbox/unread-count', { signal }),
    enabled: user.role === 'admin',
    refetchInterval: 10_000,
  });
  const notifications = useQuery({
    queryKey: ['notifications'],
    queryFn: ({ signal }) => apiFetch<{ notifications: Array<{ id: string; title: string; body: string; readAt: string | null; requestNo: string; url?: string; eventType?: string; entityId?: string | null }>; unreadCount: number }>(user.role === 'admin' ? '/api/notifications?limit=20' : '/api/notifications?limit=6', { signal }),
    enabled: user.role === 'merchant' || user.role === 'admin',
    refetchInterval: user.role === 'merchant' ? 10_000 : 15_000,
  });

  useEffect(() => {
    if (user.role === 'merchant') {
      setupMerchantAudioUnlock();
    }
  }, [user.role]);

  useEffect(() => {
    const items = notifications.data?.notifications;
    if (!items) return;
    if (!initializedNotifsRef.current) {
      items.forEach((n) => seenNotifsRef.current.add(n.id));
      initializedNotifsRef.current = true;
      return;
    }
    const freshUnread = items.filter((n) => !n.readAt && !seenNotifsRef.current.has(n.id));
    items.forEach((n) => seenNotifsRef.current.add(n.id));
    if (user.role !== 'merchant' || freshUnread.length === 0) return;

    for (const notice of freshUnread) {
      const alertType = classifyMerchantAlert({
        eventType: notice.eventType,
        url: notice.url,
        title: notice.title,
      });
      if (alertType) {
        if (alertType === 'salon_booking' || alertType === 'salon_booking_cancelled') {
          void queryClient.invalidateQueries({ queryKey: ['salon-slots'] });
          void queryClient.invalidateQueries({ queryKey: ['salon-bookings-all'] });
        } else if (alertType === 'product_list') {
          void queryClient.invalidateQueries({ queryKey: ['merchant-product-lists'] });
        }
        void queryClient.invalidateQueries({ queryKey: ['merchant-shop-chats'] });
        showToast(`🔔 ${notice.title}: ${notice.body}`);
        void triggerMerchantAlertAudio({
          type: alertType,
          dedupeKey: String(notice.entityId || notice.id),
        });
        break;
      }
    }
  }, [notifications.data?.notifications, user.role, queryClient, showToast]);

  useEffect(() => setSidebarOpen(false), [location.pathname, location.search]);
  useEffect(() => {
    localStorage.setItem('ae_language', i18n.language);
    document.documentElement.lang = i18n.language;
  }, [i18n.language]);

  const toggleVoiceAlerts = () => {
    const next = !voiceAlerts;
    setVoiceAlerts(next);
    setVoiceAlertsEnabled(next);
    if (next) {
      setupMerchantAudioUnlock();
      void triggerMerchantAlertAudio({ type: 'salon_booking', forceTest: true });
    }
  };

  const renderNotificationPopover = () => {
    if (!notificationsOpen) return null;
    return (
      <div className="notification-popover">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong>{uiText("Notifications")}</strong>
          {user.role === 'merchant' && (
            <button
              type="button"
              onClick={toggleVoiceAlerts}
              style={{
                border: '1px solid var(--border)',
                background: voiceAlerts ? 'var(--green-soft, #ecfdf5)' : 'var(--surface-alt)',
                color: voiceAlerts ? 'var(--green, #059669)' : 'var(--muted)',
                borderRadius: 999,
                padding: '3px 8px',
                fontSize: 11,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
              title={uiText("Toggle voice alerts for new bookings & product lists")}
            >
              {voiceAlerts ? <Volume2 size={13} /> : <VolumeX size={13} />}
              <span>{voiceAlerts ? uiText("Sound On") : uiText("Muted")}</span>
            </button>
          )}
        </div>
        {user.role === 'merchant' && (
          <div style={{ display: 'flex', gap: 6, marginTop: 6, marginBottom: 4, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => void triggerMerchantAlertAudio({ type: 'salon_booking', forceTest: true })}
              style={{ flex: 1, minWidth: '88px', fontSize: 10.5, fontWeight: 700, padding: '4px 6px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-alt)', cursor: 'pointer' }}
            >
              🔊 {uiText("Test Booking")}
            </button>
            <button
              type="button"
              onClick={() => void triggerMerchantAlertAudio({ type: 'salon_booking_cancelled', forceTest: true })}
              style={{ flex: 1, minWidth: '88px', fontSize: 10.5, fontWeight: 700, padding: '4px 6px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-alt)', cursor: 'pointer' }}
            >
              🔊 {uiText("Test Cancel")}
            </button>
            <button
              type="button"
              onClick={() => void triggerMerchantAlertAudio({ type: 'product_list', forceTest: true })}
              style={{ flex: 1, minWidth: '96px', fontSize: 10.5, fontWeight: 700, padding: '4px 6px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-alt)', cursor: 'pointer' }}
            >
              🔊 {uiText("Test Product List")}
            </button>
          </div>
        )}
        {notifications.data?.notifications.length ? notifications.data.notifications.map((notice) => (
          <Link key={notice.id} to={notice.url || (user.role === 'admin' ? '/orders' : '/customer-orders')} onClick={() => { setNotificationsOpen(false); if (!notice.readAt) void apiFetch(`/api/notifications/${encodeURIComponent(notice.id)}/read`, { method: 'POST' }).then(() => queryClient.invalidateQueries({ queryKey: ['notifications'] })).catch(() => {}); }} className={notice.readAt ? '' : 'unread'}>
            <b>{notice.requestNo || notice.title}</b><span>{notice.body}</span>
          </Link>
        )) : <p>{uiText("No new notifications.")}</p>}
        <Link to={user.role === 'admin' ? '/orders' : '/customer-orders'} onClick={() => setNotificationsOpen(false)}>{user.role === 'admin' ? uiText("View orders") : uiText("View all customer orders")}</Link>
      </div>
    );
  };

  const pucAccess=useQuery({queryKey:['puc-config',user.merchant_id],enabled:user.role==='merchant',queryFn:({signal})=>apiFetch<{eligible:boolean}>('/api/merchant/puc/config',{signal})});
  const salonAccess=useQuery({queryKey:['salon-config',user.merchant_id],enabled:user.role==='merchant',queryFn:({signal})=>apiFetch<{eligible:boolean}>('/api/merchant/salon/config',{signal})});
  const nav = user.role === 'admin' ? adminNav : user.role === 'field_manager' ? fieldNav : merchantNav.filter(item => (item[0] !== '/expiry-reminders' || pucAccess.data?.eligible) && (item[0] !== '/salon-bookings' || salonAccess.data?.eligible));
  const signOut = async () => {
    if (user.role === 'field_manager') {
      try { await apiFetch('/api/field/sessions/end', { method: 'POST' }); }
      catch (error) { showToast(error instanceof Error ? error.message : 'Could not finish sign-out. Please retry.', 'error'); return; }
    }
    onLogout();
  };
  return (
    <div className={`app-shell ${user.role === 'merchant' ? 'merchant-shell' : user.role === 'field_manager' ? 'field-shell' : user.role === 'admin' ? 'admin-shell' : ''}`}>
      <header className="topbar">
        <div className="topbar-left">
          {(user.role === 'admin' || user.role === 'field_manager') && <button className="icon-button mobile-menu" title={uiText("Open menu")} onClick={() => setSidebarOpen(true)}><Menu /></button>}
          <div className="brand"><img src="/logo.png" alt={uiText("AE")} style={{ height: '36px', width: 'auto', objectFit: 'contain' }} /></div>
          {user.role === 'field_manager' && <div className="field-brand-text"><strong>{uiText("Field Manager")}</strong><small>{uiText("Grow · Reach · Track")}</small></div>}
        </div>
        {user.role === 'field_manager' && <form className="field-shell-search" onSubmit={event => { event.preventDefault(); navigate(`/field?section=directory&search=${encodeURIComponent(fieldSearch.trim())}`); }}><Search size={17} /><input aria-label={uiText("Search merchants")} placeholder={uiText("Search merchants, locations…")} value={fieldSearch} onChange={event => setFieldSearch(event.target.value)} /><button type="submit">{uiText("Search")}</button></form>}
        <div className="topbar-right">
          {user.role === 'admin' && <div className="integration-health" title={t('layout.integrationStatus')}>
            <span className={status.data?.resend ? 'online' : 'offline'}>{t('layout.email')}</span>
            <span className={status.data?.whatsapp ? 'online' : 'offline'}>{t('layout.whatsapp')}</span>
          </div>}
          <label className="language-control" title={t('language.malayalam')}>
            <Languages size={17} />
            <select
              value={i18n.language.startsWith('ml') ? 'ml' : 'en'}
              onChange={(event) => void i18n.changeLanguage(event.target.value)}
              aria-label={t('language.malayalam')}
            >
              <option value="en">{uiText("EN")}</option>
              <option value="ml">മ</option>
            </select>
          </label>
          <button className="button secondary theme-toggle" aria-label={theme === 'dark' ? t('layout.lightModeShort') : t('layout.darkMode')} aria-pressed={theme === 'dark'} title={theme === 'dark' ? t('layout.lightModeShort') : t('layout.darkMode')} onClick={toggleTheme}>
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          {user.role === 'merchant' || user.role === 'admin' ? <div className="notification-menu">
            <button className="icon-button notification-button" title={uiText("Notifications")} onClick={() => setNotificationsOpen((value) => !value)}><Bell />{notifications.data?.unreadCount ? <b>{notifications.data.unreadCount}</b> : null}</button>
            {renderNotificationPopover()}
          </div> : null}
          <span className={`role-pill ${user.role}`}>{user.role === 'admin' ? t('layout.admin') : user.role === 'field_manager' ? uiText("Field Manager") : t('layout.merchant')}</span>
          <span className="topbar-user">{user.full_name || user.email}</span>
          {user.role === 'field_manager' && <Link className="field-shell-avatar" to="/field?section=profile" aria-label={uiText("Open My Profile")}>{(user.full_name || 'Field Manager').split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase()}</Link>}
          <button className="button secondary signout" onClick={() => void signOut()}><LogOut size={15} />{t('layout.signOut')}</button>
        </div>
      </header>
      <div className="shell-body">
        {(user.role === 'admin' || user.role === 'field_manager') && sidebarOpen ? <button className="sidebar-backdrop" aria-label={uiText("Close menu")} onClick={() => setSidebarOpen(false)} /> : null}
        {(user.role === 'admin' || user.role === 'field_manager') && <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
          <div className="sidebar-mobile-head"><strong>{t('layout.navigation')}</strong><button className="icon-button" title={t('common.close')} onClick={() => setSidebarOpen(false)}><X /></button></div>
          <nav>
            {nav.map(([to, label, Icon]) => (
              <NavLink key={to} to={to} className={({ isActive }) => (user.role === 'field_manager' ? location.pathname === '/field' && new URLSearchParams(to.split('?')[1]).get('section') === (new URLSearchParams(location.search).get('section') || 'home') : isActive || (to === '/merchants' && location.pathname.startsWith('/merchants/'))) ? 'active' : ''}>
                <Icon size={18} /><span>{label.startsWith('nav.') ? t(label) : uiText(label)}</span>{to === '/customer-orders' && user.role === 'merchant' && notifications.data?.unreadCount ? <b className="nav-badge">{notifications.data.unreadCount}</b> : null}{to === '/admin/whatsapp-inbox' && user.role === 'admin' && waUnread.data?.unreadMessages ? <b className="nav-badge">{waUnread.data.unreadMessages}</b> : null}
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-foot" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div><span className="status-dot online" /> {t('layout.secureWorkspace')}</div>
            {user.role !== 'field_manager' && <Link to="/legal?type=merchant">{uiText("Terms & Privacy")}</Link>}
            <button className="button secondary signout desktop-view-hidden" onClick={() => void signOut()} style={{ width: '100%', justifyContent: 'center' }}>
              <LogOut size={15} />{t('layout.signOut')}
            </button>
          </div>
        </aside>}
        <main className="main-content">
          <div className="mobile-topbar desktop-view-hidden">
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              {(user.role === 'admin' || user.role === 'field_manager') && <button className="icon-button" style={{ border: 'none', background: 'transparent', padding: 0 }} onClick={() => setSidebarOpen(true)}>
                <Menu size={28} color="#1a1a1a" strokeWidth={2} />
              </button>}
              <img src="/logo.png" alt={uiText("Affiliate AE")} style={{ height: '34px', width: 'auto', maxWidth: '92px', objectFit: 'contain' }} />
            </div>
            <div className="mobile-topbar-actions">
                <button className="icon-button" style={{ border: 'none', background: 'transparent', padding: 0 }} onClick={() => i18n.changeLanguage(i18n.language === 'en' ? 'ml' : 'en')} title={uiText("Change Language")}>
                  <Languages size={22} strokeWidth={2} />
                </button>
                <button className="button secondary theme-toggle mobile-theme-toggle" aria-label={theme === 'dark' ? t('layout.lightModeShort') : t('layout.darkMode')} aria-pressed={theme === 'dark'} onClick={toggleTheme} title={theme === 'dark' ? t('layout.lightModeShort') : t('layout.darkMode')}>
                  {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
                </button>
                {user.role === 'merchant' || user.role === 'admin' ? <>
                <div className="notification-menu">
                  <button className="icon-button notification-button" style={{ border: 'none', background: 'transparent', position: 'relative', padding: 0 }} onClick={() => setNotificationsOpen(v => !v)}>
                    <Bell size={24} color="currentColor" strokeWidth={2} />
                    {notifications.data?.unreadCount ? <span style={{ position: 'absolute', top: -4, right: -4, minWidth: '16px', height: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#ef4444', color: 'white', fontSize: '10px', fontWeight: 700, borderRadius: '8px', padding: '0 4px' }}>{notifications.data.unreadCount}</span> : null}
                  </button>
                  {renderNotificationPopover()}
                </div>
                </> : null}
            </div>
          </div>
          <FieldSignOutContext.Provider value={user.role === 'field_manager' ? signOut : null}>{children}</FieldSignOutContext.Provider>
        </main>
      </div>
      {user.role === 'field_manager' && <nav className="ae-field-footer" aria-label={uiText("Field Manager navigation")}>{[
        { section: 'home', label: 'Home', Icon: Home },
        { section: 'visits', label: 'Visits', Icon: MapPin },
        { section: 'attendance', label: 'Attendance', Icon: ReceiptText },
        { section: 'routes', label: 'Routes', Icon: MapPin },
        { section: 'profile', label: 'Profile', Icon: UserCog },
      ].map(({ section, label, Icon }) => { const current = location.pathname === '/field' ? new URLSearchParams(location.search).get('section') || 'home' : location.pathname.startsWith('/field/merchants/') && new URLSearchParams(location.search).get('visit') === '1' ? "visits" : ''; return <Link key={section} to={`/field?section=${section}`} className={`${current === section ? 'active' : ''} ${section === 'attendance' ? 'attendance' : ''}`} aria-current={current === section ? 'page' : undefined}><Icon size={22} /><span>{uiText(label)}</span></Link>; })}</nav>}
      {user.role === 'merchant' && (
        <div className="mobile-bottom-nav merchant-bottom-nav">
          <NavLink to="/dashboard" className={({ isActive }) => isActive && new URLSearchParams(location.search).get('view') !== 'reports' ? 'mobile-bottom-nav-item active' : 'mobile-bottom-nav-item'}>
            <Home />
            <span>{uiText("Home")}</span>
          </NavLink>
          <NavLink to="/customer-orders" className={({ isActive }) => isActive ? 'mobile-bottom-nav-item active' : 'mobile-bottom-nav-item'}>
            <ShoppingBag />
            <span>{uiText("Orders")}</span>
          </NavLink>
          <NavLink to="/offers" className={({ isActive }) => isActive ? 'mobile-bottom-nav-item active' : 'mobile-bottom-nav-item'}>
            <Gift />
            <span>{uiText("Offers")}</span>
          </NavLink>
          <Link to="/dashboard?view=reports" aria-current={location.pathname === '/dashboard' && new URLSearchParams(location.search).get('view') === 'reports' ? 'page' : undefined} className={location.pathname === '/dashboard' && new URLSearchParams(location.search).get('view') === 'reports' ? 'mobile-bottom-nav-item active' : 'mobile-bottom-nav-item'}><BarChartIcon /><span>{uiText("Reports")}</span></Link>
          <NavLink to="/more" className={({ isActive }) => isActive ? 'mobile-bottom-nav-item active' : 'mobile-bottom-nav-item'}>
            <MoreHorizontal />
            <span>{uiText("More")}</span>
          </NavLink>
        </div>
      )}
    </div>
  );
}
