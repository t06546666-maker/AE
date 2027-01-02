import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Briefcase,
  Store,
  CheckCircle2,
  User,
  Upload,
  Send,
  Clock,
  LogIn,
  LogOut,
  FileText,
  Save,
  Trash2,
  Megaphone,
  Bell,
  Share2,
} from 'lucide-react';
import { apiFetch } from '../api';
import { uploadDigitalMarketingMedia, isVideoUrl } from '../utils/dmUpload';

interface PosterRequest {
  id: string;
  title: string;
  category: string;
  platforms: string[];
  details: string;
  deadline: string;
  referenceImageUrl?: string;
  source: 'sales' | 'admin' | 'merchant';
  createdByName: string;
  assignedToUid?: string;
  assignedToName?: string;
  finalPosterUrl?: string;
  caption?: string;
  marketerNotes?: string;
  pendingNote?: string;
  status: 'pending' | 'assigned' | 'in_design' | 'admin_review' | 'approved' | 'revision_needed';
  adminFeedback?: string;
  createdAt: string;
}

interface AttendanceRecord {
  date: string;
  punchInAt?: string | null;
  punchOutAt?: string | null;
}

interface MetaAd {
  id: string;
  adName: string;
  postUrl?: string;
  budget: number;
  leadsCount: number;
  leadsText?: string;
  screenshotUrl?: string;
  notes?: string;
  createdAt: string;
}

type TabKey = 'dashboard' | 'works' | 'merchant_board' | 'sales_board' | 'admin_board' | 'meta_ads' | 'completed' | 'profile';

function formatTime12h(iso?: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
}

function formatDuration(startIso?: string | null, endIso?: string | null, nowMs?: number) {
  if (!startIso) return '—';
  const s = new Date(startIso).getTime();
  const e = endIso ? new Date(endIso).getTime() : (nowMs ?? Date.now());
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return '—';
  const totalSec = Math.floor((e - s) / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const sec = totalSec % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(sec).padStart(2, '0')}s`;
}

export const DigitalMarketingWorkspace: React.FC<{ user: any; onLogout?: () => void }> = ({ user, onLogout }) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [requests, setRequests] = useState<PosterRequest[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord | null>(null);
  const [attendanceHistory, setAttendanceHistory] = useState<AttendanceRecord[]>([]);
  const [attBusy, setAttBusy] = useState(false);
  const [attError, setAttError] = useState('');
  const [loading, setLoading] = useState(true);

  // Works upload form
  const [selectedRequestId, setSelectedRequestId] = useState('');
  const [finalPosterUrl, setFinalPosterUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [marketerNotes, setMarketerNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadError, setUploadError] = useState('');

  // Completed Posters folder filter
  const [completedFolder, setCompletedFolder] = useState<'all' | 'merchant' | 'sales' | 'admin'>('all');

  // Pending note editing
  const [pendingNotes, setPendingNotes] = useState<Record<string, string>>({});
  const [savingNoteId, setSavingNoteId] = useState<string | null>(null);

  // Meta Ads state
  const [metaAds, setMetaAds] = useState<MetaAd[]>([]);
  const [adName, setAdName] = useState('');
  const [adBudget, setAdBudget] = useState('');
  const [adLeadsCount, setAdLeadsCount] = useState('');
  const [adLeadsText, setAdLeadsText] = useState('');
  const [adPostUrl, setAdPostUrl] = useState('');
  const [adScreenshotUrl, setAdScreenshotUrl] = useState('');
  const [adNotes, setAdNotes] = useState('');
  const [uploadingAdPost, setUploadingAdPost] = useState(false);
  const [uploadingAdShot, setUploadingAdShot] = useState(false);
  const [savingAd, setSavingAd] = useState(false);
  const [sharingAdId, setSharingAdId] = useState<string | null>(null);
  const [salesStaff, setSalesStaff] = useState<Array<{ id: string; full_name?: string; email?: string; role?: string; digitalMarketingCategory?: string }>>([]);
  const [selectedSalesByAd, setSelectedSalesByAd] = useState<Record<string, string>>({});
  const [notifications, setNotifications] = useState<Array<{ id: string; title: string; message: string; read?: boolean; createdAt?: string }>>([]);
  const [notifOpen, setNotifOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [reqRes, attRes, adsRes, notifRes, staffRes] = await Promise.all([
        apiFetch<{ requests: PosterRequest[] }>('/api/digital-marketing/requests'),
        apiFetch<{ today: AttendanceRecord | null; history?: AttendanceRecord[] }>('/api/digital-marketing/attendance').catch(() => ({ today: null, history: [] })),
        apiFetch<{ ads: MetaAd[] }>('/api/digital-marketing/meta-ads').catch(() => ({ ads: [] })),
        apiFetch<{ notifications: Array<{ id: string; title: string; message: string; read?: boolean; createdAt?: string }> }>('/api/digital-marketing/notifications').catch(() => ({ notifications: [] })),
        apiFetch<{ staff: Array<{ id: string; full_name?: string; email?: string; role?: string; digitalMarketingCategory?: string }> }>('/api/digital-marketing/staff').catch(() => ({ staff: [] })),
      ]);
      const list = reqRes.requests || [];
      setRequests(list);
      setAttendance(attRes.today || null);
      setAttendanceHistory(attRes.history || []);
      setMetaAds(adsRes.ads || []);
      setNotifications(notifRes.notifications || []);
      const allStaff = staffRes.staff || [];
      const salesOnly = allStaff.filter((s) => s.role === 'field_manager' || s.role === 'sales' || s.digitalMarketingCategory === 'sales');
      setSalesStaff(salesOnly.length > 0 ? salesOnly : allStaff);
      const notesMap: Record<string, string> = {};
      list.forEach((r) => {
        notesMap[r.id] = r.pendingNote || '';
      });
      setPendingNotes(notesMap);
    } catch {
      setRequests([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    const refresh = () => { void apiFetch<{requests:PosterRequest[]}>('/api/digital-marketing/requests').then(result => setRequests(result.requests || [])).catch(() => {}); };
    const requestsTimer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); clearInterval(requestsTimer); window.removeEventListener('focus', refresh); };
  }, []);

  const handlePunchIn = async () => {
    setAttError('');
    setAttBusy(true);
    try {
      const res = await apiFetch<{ today: AttendanceRecord }>('/api/digital-marketing/attendance/punch-in', { method: 'POST' });
      setAttendance(res.today);
      await load();
    } catch (err: any) {
      setAttError(err?.message || 'Punch In failed');
    } finally {
      setAttBusy(false);
    }
  };

  const handlePunchOut = async () => {
    setAttError('');
    setAttBusy(true);
    try {
      const res = await apiFetch<{ today: AttendanceRecord }>('/api/digital-marketing/attendance/punch-out', { method: 'POST' });
      setAttendance(res.today);
      await load();
    } catch (err: any) {
      setAttError(err?.message || 'Punch Out failed');
    } finally {
      setAttBusy(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    setUploadingFile(true);
    try {
      const url = await uploadDigitalMarketingMedia(file);
      setFinalPosterUrl(url);
    } catch (err: any) {
      setUploadError(err?.message || 'Upload failed');
    } finally {
      setUploadingFile(false);
      e.target.value = '';
    }
  };

  const handleDeliver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequestId || !finalPosterUrl) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/digital-marketing/requests/${selectedRequestId}/deliver`, {
        method: 'PATCH',
        body: JSON.stringify({ finalPosterUrl, caption, marketerNotes }),
      });
      setSelectedRequestId('');
      setFinalPosterUrl('');
      setCaption('');
      setMarketerNotes('');
      await load();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSavePendingNote = async (id: string) => {
    setSavingNoteId(id);
    try {
      await apiFetch(`/api/digital-marketing/requests/${id}/pending-note`, {
        method: 'PATCH',
        body: JSON.stringify({ pendingNote: pendingNotes[id] || '' }),
      });
      await load();
    } finally {
      setSavingNoteId(null);
    }
  };

  const isDone = (r: PosterRequest) => r.status === 'approved' || r.status === 'admin_review';
  const salesRequests = requests.filter((r) => r.source === 'sales' || r.source === 'merchant');
  const adminRequests = requests.filter((r) => r.source === 'admin');
  const allCombinedRequests = [...salesRequests, ...adminRequests];
  const doneWorks = allCombinedRequests.filter(isDone);
  const pendingWorks = allCombinedRequests.filter((r) => !isDone(r));
  const completedPosters = requests.filter((r) => r.status === 'approved');

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="w-full md:w-64 bg-white border-b md:border-b-0 md:border-r border-slate-200 p-4 flex flex-col gap-2">
        <div className="px-3 py-2 mb-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Affiliate AE</div>
          <div className="text-lg font-bold text-slate-900">Digital Marketing</div>
        </div>
        {[
          { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { key: 'works', label: 'Works', icon: Briefcase },
          { key: 'merchant_board', label: 'Merchant Request', icon: Store },
          { key: 'sales_board', label: 'Sales Request', icon: Send },
          { key: 'admin_board', label: 'Admin / Developer', icon: FileText },
          { key: 'meta_ads', label: 'Meta Ads', icon: Megaphone },
          { key: 'completed', label: 'Completed Posters', icon: CheckCircle2 },
          { key: 'profile', label: 'Profile', icon: User },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              onClick={() => setTab(item.key as TabKey)}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                active ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </aside>

      {/* Main */}
      <main className="flex-1 p-6 max-w-6xl mx-auto w-full space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              {tab === 'dashboard' && 'Digital Marketer Dashboard'}
              {tab === 'works' && 'Works — Sales & Admin Requests'}
              {tab === 'meta_ads' && 'Meta Ads & Leads'}
              {tab === 'merchant_board' && 'Merchant Request'}
              {tab === 'sales_board' && 'Sales Request'}
              {tab === 'admin_board' && 'Admin / Developer Request'}
              {tab === 'completed' && 'Completed Posters'}
              {tab === 'profile' && 'Digital Marketer Profile'}
            </h1>
            <p className="text-sm text-slate-500">Welcome, {user?.name || user?.email || 'Digital Marketer'}</p>
          </div>
          <div className="flex items-center gap-2 relative">
            <button
              type="button"
              onClick={() => setNotifOpen((prev) => !prev)}
              className="relative p-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              title="Notifications"
            >
              <Bell className="w-4 h-4" />
              {notifications.filter((n) => !n.read).length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {notifications.filter((n) => !n.read).length}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="absolute right-0 top-11 z-30 w-80 bg-white rounded-2xl border border-slate-200 shadow-xl p-3 space-y-2">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="text-xs font-bold text-slate-900">Notifications</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch('/api/digital-marketing/notifications/mark-read', { method: 'POST' }).catch(() => null);
                      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
                    }}
                    className="text-[11px] font-semibold text-indigo-600 hover:underline"
                  >
                    Mark all read
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto space-y-2">
                  {notifications.length === 0 ? (
                    <div className="text-xs text-slate-400 py-4 text-center">No notifications yet.</div>
                  ) : (
                    notifications.map((n) => (
                      <div key={n.id} className={`p-2 rounded-xl border text-xs ${n.read ? 'bg-slate-50 border-slate-100' : 'bg-indigo-50/60 border-indigo-100'}`}>
                        <div className="font-semibold text-slate-900">{n.title}</div>
                        <div className="text-slate-600 mt-0.5">{n.message}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
            <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">
              Active Staff
            </span>
            {onLogout && (
              <button
                onClick={onLogout}
                className="px-3 py-1 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Sign out
              </button>
            )}
          </div>
        </div>

        {/* 4-GRID DASHBOARD */}
        {tab === 'dashboard' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Grid 1: Attendance */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <Clock className="w-5 h-5 text-indigo-600" />
                  <span>Attendance (Today)</span>
                </div>
                <span className="text-xs text-slate-400">{new Date().toLocaleDateString()}</span>
              </div>
              <div className="grid grid-cols-3 gap-3 bg-slate-50 rounded-xl p-3 text-sm">
                <div>
                  <div className="text-xs text-slate-500">Start Time</div>
                  <div className="font-bold text-emerald-700 mt-0.5">{formatTime12h(attendance?.punchInAt)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Ending Time</div>
                  <div className="font-bold text-rose-700 mt-0.5">{formatTime12h(attendance?.punchOutAt)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Worked</div>
                  <div className="font-bold text-indigo-700 mt-0.5">{formatDuration(attendance?.punchInAt, attendance?.punchOutAt, nowMs)}</div>
                </div>
              </div>
              {attError && <div className="text-xs text-rose-600 font-medium">{attError}</div>}
              <div className="flex gap-3">
                <button
                  onClick={handlePunchIn}
                  disabled={attBusy || Boolean(attendance?.punchInAt)}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  <LogIn className="w-4 h-4" />
                  {attendance?.punchInAt ? 'Punched In' : 'Punch In'}
                </button>
                <button
                  onClick={handlePunchOut}
                  disabled={attBusy || !attendance?.punchInAt || Boolean(attendance?.punchOutAt)}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  {attendance?.punchOutAt ? 'Punched Out' : 'Punch Out'}
                </button>
              </div>
            </div>

            {/* Grid 2: Requests from Sales */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="font-bold text-slate-900">Requests from Sales</div>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700">
                  Total: {salesRequests.length}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 text-center">
                <div className="bg-emerald-50 rounded-xl p-2.5">
                  <div className="text-xs text-emerald-700">Done</div>
                  <div className="text-xl font-bold text-emerald-700">{salesRequests.filter(isDone).length}</div>
                </div>
                <div className="bg-amber-50 rounded-xl p-2.5">
                  <div className="text-xs text-amber-700">Pending</div>
                  <div className="text-xl font-bold text-amber-700">{salesRequests.filter((r) => !isDone(r)).length}</div>
                </div>
              </div>
              <div className="space-y-1.5 max-h-28 overflow-y-auto text-xs">
                {salesRequests.slice(0, 4).map((r) => (
                  <div key={r.id} className="flex items-center justify-between py-1 border-b border-slate-100">
                    <span className="truncate font-medium text-slate-700">{r.title}</span>
                    <span className="text-slate-500 shrink-0 ml-2">{r.status.replace('_', ' ')}</span>
                  </div>
                ))}
                {salesRequests.length === 0 && <div className="text-slate-400">No sales requests yet.</div>}
              </div>
            </div>

            {/* Grid 3: Requests from Admin / Developer */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="font-bold text-slate-900">Requests from Admin / Developer</div>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700">
                  Total: {adminRequests.length}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 text-center">
                <div className="bg-emerald-50 rounded-xl p-2.5">
                  <div className="text-xs text-emerald-700">Done</div>
                  <div className="text-xl font-bold text-emerald-700">{adminRequests.filter(isDone).length}</div>
                </div>
                <div className="bg-amber-50 rounded-xl p-2.5">
                  <div className="text-xs text-amber-700">Pending</div>
                  <div className="text-xl font-bold text-amber-700">{adminRequests.filter((r) => !isDone(r)).length}</div>
                </div>
              </div>
              <div className="space-y-1.5 max-h-28 overflow-y-auto text-xs">
                {adminRequests.slice(0, 4).map((r) => (
                  <div key={r.id} className="flex items-center justify-between py-1 border-b border-slate-100">
                    <span className="truncate font-medium text-slate-700">{r.title}</span>
                    <span className="text-slate-500 shrink-0 ml-2">{r.status.replace('_', ' ')}</span>
                  </div>
                ))}
                {adminRequests.length === 0 && <div className="text-slate-400">No admin requests yet.</div>}
              </div>
            </div>

            {/* Grid 4: Works */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <Briefcase className="w-5 h-5 text-indigo-600" />
                  <span>Works</span>
                </div>
                <span className="text-xs text-slate-500">All Sales + Admin</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-slate-50 rounded-xl p-2.5">
                  <div className="text-xs text-slate-500">Total</div>
                  <div className="text-xl font-bold text-slate-900">{allCombinedRequests.length}</div>
                </div>
                <div className="bg-emerald-50 rounded-xl p-2.5">
                  <div className="text-xs text-emerald-700">Done</div>
                  <div className="text-xl font-bold text-emerald-700">{doneWorks.length}</div>
                </div>
                <div className="bg-amber-50 rounded-xl p-2.5">
                  <div className="text-xs text-amber-700">Pending</div>
                  <div className="text-xl font-bold text-amber-700">{pendingWorks.length}</div>
                </div>
              </div>
              <button
                onClick={() => setTab('works')}
                className="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 flex items-center justify-center gap-2"
              >
                <Upload className="w-4 h-4" />
                Open Works & Upload
              </button>
            </div>
          </div>
        )}

        {/* WORKS PAGE */}
        {tab === 'works' && (
          <div className="space-y-6">
            {/* Auto-generated counts */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">Total Requests (Sales + Admin)</div>
                <div className="text-2xl font-bold text-slate-900 mt-1">{allCombinedRequests.length}</div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">Work Done</div>
                <div className="text-2xl font-bold text-emerald-600 mt-1">{doneWorks.length}</div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">Pending Works</div>
                <div className="text-2xl font-bold text-amber-600 mt-1">{pendingWorks.length}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Upload Work Done with Dropdown */}
              <form onSubmit={handleDeliver} className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <h2 className="font-bold text-slate-900">Upload Completed Work</h2>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Select Sales or Admin Request *</label>
                  <select
                    value={selectedRequestId}
                    onChange={(e) => setSelectedRequestId(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="">-- Choose Request --</option>
                    {allCombinedRequests.map((r) => (
                      <option key={r.id} value={r.id}>
                        [{r.source === 'admin' ? 'Admin' : 'Sales'}] {r.title} ({r.status.replace('_', ' ')})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Upload Final Poster / Video (Max 20 MB) or Paste Google Link *</label>
                  <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-semibold cursor-pointer hover:bg-indigo-100">
                    <Upload className="w-4 h-4" />
                    <span>{uploadingFile ? 'Uploading...' : 'Choose Image / Video'}</span>
                    <input type="file" accept="image/*,video/*" onChange={handleFileChange} className="hidden" />
                  </label>
                  <input
                    type="url"
                    value={finalPosterUrl.startsWith('data:') ? '' : finalPosterUrl}
                    onChange={(e) => setFinalPosterUrl(e.target.value)}
                    placeholder="Or paste Google Drive / Video link (https://...)"
                    className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                  {uploadError && <div className="text-xs text-rose-600 mt-1">{uploadError}</div>}
                  {finalPosterUrl && (
                    isVideoUrl(finalPosterUrl) ? (
                      <video src={finalPosterUrl} controls className="mt-2 max-h-40 rounded-xl border w-full" />
                    ) : (
                      <img src={finalPosterUrl} alt="Preview" className="mt-2 max-h-36 rounded-xl border" />
                    )
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Caption / Details</label>
                  <textarea
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    rows={2}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    placeholder="Caption or hashtags..."
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Notes for Admin</label>
                  <input
                    value={marketerNotes}
                    onChange={(e) => setMarketerNotes(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    placeholder="Optional notes..."
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting || !selectedRequestId || !finalPosterUrl}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  <Send className="w-4 h-4" />
                  {submitting ? 'Uploading...' : 'Submit Work Done'}
                </button>
              </form>

              {/* Pending Works & Notes */}
              <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 font-bold text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-amber-600" />
                  <span>Pending Works (Sales & Admin)</span>
                </div>
                {loading ? (
                  <div className="p-8 text-center text-sm text-slate-400">Loading...</div>
                ) : pendingWorks.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-400">All Sales & Admin requests are done!</div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {pendingWorks.map((r) => (
                      <div key={r.id} className="p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 mr-2">
                              {r.source === 'admin' ? 'Admin' : 'Sales'}
                            </span>
                            <span className="font-semibold text-sm text-slate-900">{r.title}</span>
                          </div>
                          <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-semibold">
                            {r.status.replace('_', ' ')}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!window.confirm(`Delete "${r.title}"?`)) return;
                              await apiFetch(`/api/digital-marketing/requests/${r.id}`, { method: 'DELETE' });
                              await load();
                            }}
                            className="p-1 rounded-lg text-rose-600 hover:bg-rose-50"
                            title="Delete request"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {r.details && <p className="text-xs text-slate-500">{r.details}</p>}
                        {!r.referenceImageUrl && <p className="text-xs text-amber-700">No reference photo was attached to this brief. Ask Sales to add the original photo.</p>}
                        {r.referenceImageUrl && (
                          isVideoUrl(r.referenceImageUrl) ? (
                            <video src={r.referenceImageUrl} controls className="max-h-32 rounded-xl border" />
                          ) : (
                            <a href={r.referenceImageUrl} target="_blank" rel="noreferrer" className="inline-block">
                              <img src={r.referenceImageUrl} alt={r.title} className="max-h-32 rounded-xl border" />
                            </a>
                          )
                        )}
                        <div className="flex gap-2">
                          <textarea
                            rows={2}
                            value={pendingNotes[r.id] || ''}
                            onChange={(e) => setPendingNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                            placeholder="Type pending work update / reason..."
                            className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleSavePendingNote(r.id)}
                            disabled={savingNoteId === r.id}
                            className="px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-semibold hover:bg-slate-900 flex items-center gap-1 self-end"
                          >
                            <Save className="w-3.5 h-3.5" />
                            {savingNoteId === r.id ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* META ADS */}
        {tab === 'meta_ads' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!adName.trim()) return;
                setSavingAd(true);
                try {
                  await apiFetch('/api/digital-marketing/meta-ads', {
                    method: 'POST',
                    body: JSON.stringify({
                      adName: adName.trim(),
                      postUrl: adPostUrl,
                      budget: Number(adBudget) || 0,
                      leadsCount: Number(adLeadsCount) || 0,
                      leadsText: adLeadsText,
                      screenshotUrl: adScreenshotUrl,
                      notes: adNotes,
                    }),
                  });
                  setAdName('');
                  setAdBudget('');
                  setAdLeadsCount('');
                  setAdLeadsText('');
                  setAdPostUrl('');
                  setAdScreenshotUrl('');
                  setAdNotes('');
                  await load();
                } finally {
                  setSavingAd(false);
                }
              }}
              className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-4"
            >
              <h2 className="font-bold text-slate-900">Add Meta Ad &amp; Leads</h2>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ad Name * (e.g. First Ad, Second Ad)</label>
                <input
                  value={adName}
                  onChange={(e) => setAdName(e.target.value)}
                  required
                  placeholder="First Ad — Salon Offer"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Budget / Cost (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={adBudget}
                    onChange={(e) => setAdBudget(e.target.value)}
                    placeholder="1500"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Leads Count</label>
                  <input
                    type="number"
                    min="0"
                    value={adLeadsCount}
                    onChange={(e) => setAdLeadsCount(e.target.value)}
                    placeholder="24"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Upload Ad Post / Video (Max 20 MB) or Paste Google Link</label>
                <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-semibold cursor-pointer hover:bg-indigo-100">
                  <Upload className="w-4 h-4" />
                  <span>{uploadingAdPost ? 'Uploading...' : 'Choose Ad Image / Video'}</span>
                  <input
                    type="file"
                    accept="image/*,video/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setUploadingAdPost(true);
                      try {
                        setUploadError('');
                        setAdPostUrl(await uploadDigitalMarketingMedia(f));
                      } catch (err: any) {
                        setUploadError(err?.message || 'Ad post upload failed');
                      } finally {
                        setUploadingAdPost(false);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
                <input
                  type="url"
                  value={adPostUrl.startsWith('data:') ? '' : adPostUrl}
                  onChange={(e) => setAdPostUrl(e.target.value)}
                  placeholder="Or paste Google Drive / Video link (https://...)"
                  className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                {adPostUrl && (
                  isVideoUrl(adPostUrl) ? (
                    <video src={adPostUrl} controls className="mt-2 max-h-32 rounded-xl border w-full" />
                  ) : (
                    <img src={adPostUrl} alt="Ad Post" className="mt-2 max-h-28 rounded-xl border" />
                  )
                )}
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700">Leads (Manual or CSV/Excel)</label>
                  <label className="text-xs font-semibold text-indigo-600 cursor-pointer hover:underline">
                    Import CSV
                    <input
                      type="file"
                      accept=".csv,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const reader = new FileReader();
                        reader.onload = () => setAdLeadsText(String(reader.result || ''));
                        reader.readAsText(f);
                      }}
                    />
                  </label>
                </div>
                <textarea
                  value={adLeadsText}
                  onChange={(e) => setAdLeadsText(e.target.value)}
                  rows={3}
                  placeholder="Paste or type lead names & phone numbers..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Upload Leads Screenshot / PDF / File (Optional)</label>
                <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold cursor-pointer hover:bg-slate-200">
                  <Upload className="w-4 h-4" />
                  <span>{uploadingAdShot ? 'Uploading...' : 'Choose Screenshot / PDF / File'}</span>
                  <input
                    type="file"
                    accept="image/*,.pdf,.csv,.xlsx,.xls,.doc,.docx"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setUploadingAdShot(true);
                      try {
                        setUploadError('');
                        setAdScreenshotUrl(await uploadDigitalMarketingMedia(f));
                      } catch (err: any) {
                        setUploadError(err?.message || 'File upload failed');
                      } finally {
                        setUploadingAdShot(false);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
                {uploadError && (
                  <p className="mt-1 text-xs font-medium text-rose-600">{uploadError}</p>
                )}
                {adScreenshotUrl && (
                  /\.(png|jpe?g|gif|webp)(\?|$)/i.test(adScreenshotUrl) ? (
                    <img src={adScreenshotUrl} alt="Leads Attachment" className="mt-2 max-h-28 rounded-xl border" />
                  ) : (
                    <a href={adScreenshotUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-semibold text-indigo-600 underline">
                      View Uploaded Leads File
                    </a>
                  )
                )}
              </div>
              <button
                type="submit"
                disabled={savingAd || uploadingAdPost || uploadingAdShot}
                className="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50"
              >
                {uploadingAdPost || uploadingAdShot ? 'Waiting for upload...' : savingAd ? 'Saving...' : 'Save Meta Ad'}
              </button>
            </form>

            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 font-bold text-slate-900">
                Running &amp; Logged Meta Ads ({metaAds.length})
              </div>
              <div className="divide-y divide-slate-100">
                {metaAds.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-400">No Meta Ads logged yet.</div>
                ) : (
                  metaAds.map((ad) => (
                    <div key={ad.id} className="p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-bold text-slate-900 text-sm">{ad.adName}</div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                            Leads: {ad.leadsCount}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold">
                            Budget: ₹{ad.budget}
                          </span>
                        </div>
                      </div>
                      {ad.postUrl && (
                        isVideoUrl(ad.postUrl) ? (
                          <video src={ad.postUrl} controls className="max-h-40 rounded-xl border w-full" />
                        ) : (
                          <img src={ad.postUrl} alt={ad.adName} className="max-h-36 rounded-xl border" />
                        )
                      )}
                      {ad.leadsText && (
                        <pre className="text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100 whitespace-pre-wrap max-h-28 overflow-y-auto">
                          {ad.leadsText}
                        </pre>
                      )}
                      {ad.screenshotUrl && (
                        /\.(png|jpe?g|gif|webp)(\?|$)/i.test(ad.screenshotUrl) ? (
                          <img src={ad.screenshotUrl} alt="Leads Attachment" className="max-h-32 rounded-xl border" />
                        ) : (
                          <a href={ad.screenshotUrl} target="_blank" rel="noreferrer" className="inline-block text-xs font-semibold text-indigo-600 underline">
                            View / Download Leads File
                          </a>
                        )
                      )}
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs text-slate-500">
                          {(ad as any).sharedTo === 'sales_and_admin' ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                              Shared: {(ad as any).sharedSalesName ? `${(ad as any).sharedSalesName} + Admin` : 'Sales + Admin'}
                            </span>
                          ) : (ad as any).sharedTo === 'admin_only' ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-semibold">Shared: Admin Only</span>
                          ) : (
                            <span>Not shared yet</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={selectedSalesByAd[ad.id] || ''}
                            onChange={(e) => setSelectedSalesByAd((prev) => ({ ...prev, [ad.id]: e.target.value }))}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
                          >
                            <option value="">Select Field Manager...</option>
                            {salesStaff.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.full_name || s.email || s.id}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={sharingAdId === ad.id || !selectedSalesByAd[ad.id]}
                            onClick={async () => {
                              const salesUid = selectedSalesByAd[ad.id];
                              const person = salesStaff.find((s) => s.id === salesUid);
                              setSharingAdId(ad.id);
                              try {
                                await apiFetch(`/api/digital-marketing/meta-ads/${ad.id}/share-leads`, {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    target: 'sales',
                                    salesUid,
                                    salesName: person?.full_name || person?.email || 'Sales',
                                  }),
                                });
                                await load();
                              } finally {
                                setSharingAdId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50"
                          >
                            <Share2 className="w-3 h-3" />
                            Share to Sales (Auto-copy Admin)
                          </button>
                          <button
                            type="button"
                            disabled={sharingAdId === ad.id}
                            onClick={async () => {
                              setSharingAdId(ad.id);
                              try {
                                await apiFetch(`/api/digital-marketing/meta-ads/${ad.id}/share-leads`, {
                                  method: 'POST',
                                  body: JSON.stringify({ target: 'admin' }),
                                });
                                await load();
                              } finally {
                                setSharingAdId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50"
                          >
                            <Share2 className="w-3 h-3" />
                            Share to Admin Only
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/digital-marketing/meta-ads/${ad.id}`, { method: 'DELETE' });
                              await load();
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-600 text-xs font-semibold hover:bg-rose-100"
                            title="Delete Meta Ad"
                          >
                            <Trash2 className="w-3 h-3" />
                            Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* MERCHANT / SALES / ADMIN REQUEST BOARDS */}
        {(tab === 'merchant_board' || tab === 'sales_board' || tab === 'admin_board') && (
          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
            {(() => {
              const filtered =
                tab === 'merchant_board'
                  ? requests.filter((r) => r.source === 'merchant')
                  : tab === 'sales_board'
                  ? requests.filter((r) => r.source === 'sales')
                  : requests.filter((r) => r.source === 'admin');
              if (filtered.length === 0) {
                return <div className="p-8 text-center text-sm text-slate-400">No requests in this section yet.</div>;
              }
              return filtered.map((r) => (
                <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-4">
                    {r.referenceImageUrl ? (
                      isVideoUrl(r.referenceImageUrl) ? (
                        <video src={r.referenceImageUrl} controls className="w-20 h-20 rounded-xl object-cover border shrink-0" />
                      ) : (
                        <a href={r.referenceImageUrl} target="_blank" rel="noreferrer" className="shrink-0">
                          <img src={r.referenceImageUrl} alt={r.title} className="w-20 h-20 rounded-xl object-cover border" />
                        </a>
                      )
                    ) : null}
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-slate-900 text-sm">{r.title}</span>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 capitalize">{r.source}</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-1">{r.details || 'No details'}</div>
                      <div className="text-xs text-slate-400 mt-1">
                        By {r.createdByName}{r.deadline ? ` • Due: ${r.deadline}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
                      {r.status.replace('_', ' ')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRequestId(r.id);
                        setTab('works');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
                    >
                      Open in Works
                    </button>
                  </div>
                </div>
              ));
            })()}
          </div>
        )}

        {/* COMPLETED POSTERS (3 FOLDERS) */}
        {tab === 'completed' && (
          <div className="space-y-4">
            <div className="flex gap-2 flex-wrap">
              {[
                { key: 'all', label: `All (${completedPosters.length})` },
                { key: 'merchant', label: `Merchant Request (${completedPosters.filter((r) => r.source === 'merchant').length})` },
                { key: 'sales', label: `Sales Request (${completedPosters.filter((r) => r.source === 'sales').length})` },
                { key: 'admin', label: `Developer / Admin (${completedPosters.filter((r) => r.source === 'admin').length})` },
              ].map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setCompletedFolder(f.key as any)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
                    completedFolder === f.key ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
              {completedPosters.filter((r) => completedFolder === 'all' || r.source === completedFolder).length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-400">No completed posters in this folder yet.</div>
              ) : (
                completedPosters
                  .filter((r) => completedFolder === 'all' || r.source === completedFolder)
                  .map((r) => (
                    <div key={r.id} className="p-4 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        {r.finalPosterUrl && (
                          isVideoUrl(r.finalPosterUrl) ? (
                            <video src={r.finalPosterUrl} controls className="w-16 h-16 rounded-xl object-cover border" />
                          ) : (
                            <img src={r.finalPosterUrl} alt={r.title} className="w-16 h-16 rounded-xl object-cover border" />
                          )
                        )}
                        <div>
                          <div className="font-semibold text-slate-900 text-sm">{r.title}</div>
                          <div className="text-xs text-slate-500 capitalize">{r.source} • {r.caption || 'Approved'}</div>
                        </div>
                      </div>
                      <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700">Approved</span>
                    </div>
                  ))
              )}
            </div>
          </div>
        )}

        {/* PROFILE */}
        {tab === 'profile' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 max-w-xl space-y-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xl">
                {(user?.name || 'DM').slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="text-lg font-bold text-slate-900">{user?.name || 'Digital Marketer'}</div>
                <div className="text-sm text-slate-500">{user?.email || '—'}</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4 pt-4 border-t border-slate-100 text-sm">
              <div>
                <div className="text-slate-400">Role</div>
                <div className="font-semibold text-slate-800">Digital Marketing</div>
              </div>
              <div>
                <div className="text-slate-400">Completed Posters</div>
                <div className="font-semibold text-slate-800">{completedPosters.length}</div>
              </div>
            </div>
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <div className="text-xs font-bold uppercase text-slate-500">My Attendance Logs</div>
              <div className="border rounded-xl divide-y max-h-56 overflow-y-auto">
                {attendanceHistory.length === 0 ? (
                  <div className="p-3 text-xs text-slate-400">No attendance logs yet.</div>
                ) : (
                  attendanceHistory.map((a) => (
                    <div key={a.date} className="p-2.5 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">{a.date}</span>
                      <span>
                        In: {formatTime12h(a.punchInAt)} • Out: {formatTime12h(a.punchOutAt)} • <strong>{formatDuration(a.punchInAt, a.punchOutAt, nowMs)}</strong>
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default DigitalMarketingWorkspace;
