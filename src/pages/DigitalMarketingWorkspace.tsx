import React, { useEffect, useState } from 'react';
import { LayoutDashboard, Store, CheckCircle2, User, Upload, Send, Clock, AlertCircle, Image as ImageIcon } from 'lucide-react';
import { apiFetch } from '../api';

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
  status: 'pending' | 'assigned' | 'in_design' | 'admin_review' | 'approved' | 'revision_needed';
  adminFeedback?: string;
  createdAt: string;
}

type TabKey = 'dashboard' | 'merchant_board' | 'completed' | 'profile';

export const DigitalMarketingWorkspace: React.FC<{ user: any }> = ({ user }) => {
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [requests, setRequests] = useState<PosterRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<PosterRequest | null>(null);
  const [finalPosterUrl, setFinalPosterUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [marketerNotes, setMarketerNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ requests: PosterRequest[] }>('/digital-marketing/requests');
      setRequests(res.requests || []);
    } catch {
      setRequests([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setFinalPosterUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleDeliver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !finalPosterUrl) return;
    setSubmitting(true);
    try {
      await apiFetch(`/digital-marketing/requests/${selected.id}/deliver`, {
        method: 'PATCH',
        body: JSON.stringify({ finalPosterUrl, caption, marketerNotes }),
      });
      setSelected(null);
      setFinalPosterUrl('');
      setCaption('');
      setMarketerNotes('');
      await load();
    } finally {
      setSubmitting(false);
    }
  };

  const assignedByAdmin = requests.filter((r) => r.status === 'assigned' || r.status === 'revision_needed');
  const merchantRequests = requests.filter((r) => r.source === 'merchant' || r.source === 'sales');
  const completedPosters = requests.filter((r) => r.status === 'approved');
  const pendingReview = requests.filter((r) => r.status === 'admin_review');

  const visibleList =
    tab === 'merchant_board'
      ? merchantRequests
      : tab === 'completed'
      ? completedPosters
      : requests.filter((r) => r.status !== 'approved');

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
          { key: 'merchant_board', label: 'Merchant Request Board', icon: Store },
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
              {tab === 'merchant_board' && 'Merchant Request Board'}
              {tab === 'completed' && 'Completed Posters'}
              {tab === 'profile' && 'Digital Marketer Profile'}
            </h1>
            <p className="text-sm text-slate-500">Welcome, {user?.name || user?.email || 'Digital Marketer'}</p>
          </div>
          <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">
            Active Staff
          </span>
        </div>

        {tab === 'profile' ? (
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
          </div>
        ) : (
          <>
            {/* KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">Assigned Projects</div>
                <div className="text-2xl font-bold text-indigo-600 mt-1">{assignedByAdmin.length}</div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">Merchant Requests</div>
                <div className="text-2xl font-bold text-slate-900 mt-1">{merchantRequests.length}</div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">Pending Admin Review</div>
                <div className="text-2xl font-bold text-amber-600 mt-1">{pendingReview.length}</div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">Completed Posters</div>
                <div className="text-2xl font-bold text-emerald-600 mt-1">{completedPosters.length}</div>
              </div>
            </div>

            {/* List */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 font-semibold text-slate-800">
                {tab === 'completed' ? 'Approved & Completed Posters' : 'Assigned Projects & Requests'}
              </div>
              {loading ? (
                <div className="p-8 text-center text-slate-400 text-sm">Loading requests...</div>
              ) : visibleList.length === 0 ? (
                <div className="p-8 text-center text-slate-400 text-sm">No poster requests found.</div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {visibleList.map((req) => (
                    <div key={req.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50">
                      <div className="flex items-start gap-4">
                        {req.finalPosterUrl || req.referenceImageUrl ? (
                          <img
                            src={req.finalPosterUrl || req.referenceImageUrl}
                            alt={req.title}
                            className="w-16 h-16 rounded-xl object-cover border border-slate-200 bg-slate-100"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400">
                            <ImageIcon className="w-6 h-6" />
                          </div>
                        )}
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-slate-900">{req.title}</span>
                            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{req.category}</span>
                            <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 capitalize">{req.source}</span>
                          </div>
                          <p className="text-xs text-slate-500 mt-1 line-clamp-2">{req.details || 'No extra details'}</p>
                          <div className="flex items-center gap-3 text-xs text-slate-400 mt-1">
                            <span>By: {req.createdByName}</span>
                            {req.deadline && (
                              <span className="flex items-center gap-1">
                                <Clock className="w-3 h-3" /> {req.deadline}
                              </span>
                            )}
                          </div>
                          {req.status === 'revision_needed' && req.adminFeedback && (
                            <div className="mt-2 text-xs text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg flex items-center gap-1.5">
                              <AlertCircle className="w-3.5 h-3.5" />
                              <span>Admin Feedback: {req.adminFeedback}</span>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
                          {req.status.replace('_', ' ')}
                        </span>
                        {req.status !== 'approved' && (
                          <button
                            onClick={() => {
                              setSelected(req);
                              setFinalPosterUrl(req.finalPosterUrl || '');
                              setCaption(req.caption || '');
                              setMarketerNotes(req.marketerNotes || '');
                            }}
                            className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 flex items-center gap-1.5"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            Upload Final Poster
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {/* Deliver Modal */}
      {selected && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleDeliver} className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Deliver Final Poster — {selected.title}</h2>
              <button type="button" onClick={() => setSelected(null)} className="text-slate-400 hover:text-slate-600 text-sm">
                Close
              </button>
            </div>
            {selected.referenceImageUrl && (
              <div>
                <div className="text-xs font-medium text-slate-500 mb-1">Sales Reference Image</div>
                <img src={selected.referenceImageUrl} alt="Reference" className="max-h-36 rounded-xl border border-slate-200" />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Upload Final Poster *</label>
              <input type="file" accept="image/*" onChange={handleFileChange} className="text-xs" required={!finalPosterUrl} />
              {finalPosterUrl && <img src={finalPosterUrl} alt="Preview" className="mt-2 max-h-40 rounded-xl border border-slate-200" />}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Caption / Hashtags</label>
              <textarea
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                rows={2}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                placeholder="Write post caption..."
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
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSelected(null)} className="px-4 py-2 rounded-xl border text-sm">
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !finalPosterUrl}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 flex items-center gap-1.5"
              >
                <Send className="w-4 h-4" />
                {submitting ? 'Sending...' : 'Send for Admin Review'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default DigitalMarketingWorkspace;
