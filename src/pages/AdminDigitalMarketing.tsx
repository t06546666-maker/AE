import React, { useEffect, useState } from 'react';
import { UserPlus, Send, CheckCircle2, RotateCcw, Eye, Users, FolderKanban, Image as ImageIcon, Upload, Download, Trash2 } from 'lucide-react';
import { apiFetch } from '../api';
import { uploadDigitalMarketingMedia, isVideoUrl } from '../utils/dmUpload';
import { DigitalMarketingWorkspace } from './DigitalMarketingWorkspace';

interface StaffMember {
  id: string;
  name: string;
  email: string;
  phone: string;
  role?: string;
  category?: 'digital_marketing' | 'sales';
  active: boolean;
}

interface PosterRequest {
  id: string;
  title: string;
  category: string;
  platforms: string[];
  details: string;
  deadline: string;
  referenceImageUrl?: string;
  source: string;
  createdByName: string;
  assignedToUid?: string;
  assignedToName?: string;
  assignedToEmail?: string;
  finalPosterUrl?: string;
  caption?: string;
  marketerNotes?: string;
  status: string;
  adminFeedback?: string;
  createdAt: string;
}

interface AttendanceLog {
  id: string;
  uid: string;
  name: string;
  email?: string;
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
  createdByUid?: string;
  createdByEmail?: string;
  createdByName?: string;
  createdAt: string;
}

function formatWorked(startIso?: string | null, endIso?: string | null) {
  if (!startIso) return '—';
  const s = new Date(startIso).getTime();
  const e = endIso ? new Date(endIso).getTime() : Date.now();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return '—';
  const totalSec = Math.floor((e - s) / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const sec = totalSec % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(sec).padStart(2, '0')}s`;
}

export const AdminDigitalMarketing: React.FC = () => {
  const [tab, setTab] = useState<'assign' | 'review' | 'staff'>('assign');
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [requests, setRequests] = useState<PosterRequest[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceLog[]>([]);
  const [metaAds, setMetaAds] = useState<MetaAd[]>([]);
  const [selectedStaff, setSelectedStaff] = useState<StaffMember | null>(null);
  const [profileTab, setProfileTab] = useState<'works' | 'meta_ads' | 'attendance'>('works');
  const [loading, setLoading] = useState(true);

  // Assign Project Form
  const [title, setTitle] = useState('');
  const [assignedToUid, setAssignedToUid] = useState('');
  const [category, setCategory] = useState('Offer');
  const [details, setDetails] = useState('');
  const [deadline, setDeadline] = useState('');
  const [referenceImageUrl, setReferenceImageUrl] = useState('');
  const [uploadingRef, setUploadingRef] = useState(false);
  const [refUploadError, setRefUploadError] = useState('');
  const [savingProject, setSavingProject] = useState(false);

  // Add Staff Modal
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffCategory, setStaffCategory] = useState<'digital_marketing' | 'sales'>('digital_marketing');
  const [staffError, setStaffError] = useState('');
  const [savingStaff, setSavingStaff] = useState(false);

  // Review Modal
  const [reviewItem, setReviewItem] = useState<PosterRequest | null>(null);
  const [feedback, setFeedback] = useState('');
  const [reviewing, setReviewing] = useState(false);

  // Cleanup / Delete Modals
  const [confirmDeleteStaff, setConfirmDeleteStaff] = useState<StaffMember | null>(null);
  const [deletingStaff, setDeletingStaff] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resettingAll, setResettingAll] = useState(false);
  const [adminError, setAdminError] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [sRes, rRes, attRes, adsRes] = await Promise.all([
        apiFetch<{ staff: StaffMember[] }>('/api/digital-marketing/staff'),
        apiFetch<{ requests: PosterRequest[] }>('/api/digital-marketing/requests'),
        apiFetch<{ records: AttendanceLog[] }>('/api/digital-marketing/attendance/all').catch(() => ({ records: [] })),
        apiFetch<{ ads: MetaAd[] }>('/api/digital-marketing/meta-ads').catch(() => ({ ads: [] })),
      ]);
      setStaff(sRes.staff || []);
      setRequests(rRes.requests || []);
      setAttendanceLogs(attRes.records || []);
      setMetaAds(adsRes.ads || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);

  const handleRefFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRefUploadError('');
    setUploadingRef(true);
    try {
      const url = await uploadDigitalMarketingMedia(file);
      setReferenceImageUrl(url);
    } catch (err: any) {
      setRefUploadError(err?.message || 'Upload failed. Please try again.');
    } finally {
      setUploadingRef(false);
      e.target.value = '';
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || uploadingRef) return;
    setAdminError('');
    setSavingProject(true);
    try {
      const chosen = staff.find((s) => s.id === assignedToUid);
      await apiFetch('/api/digital-marketing/requests', {
        method: 'POST',
        body: JSON.stringify({
          title,
          category,
          details,
          deadline,
          referenceImageUrl,
          assignedToUid: assignedToUid || '',
          assignedToName: chosen?.name || '',
        }),
      });
      setTitle('');
      setDetails('');
      setDeadline('');
      setReferenceImageUrl('');
      setRefUploadError('');
      await load();
    } catch (err: any) {
      setAdminError(err?.message || 'Failed to assign project.');
    } finally {
      setSavingProject(false);
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffName || !staffEmail) return;
    setStaffError('');
    setSavingStaff(true);
    try {
      await apiFetch('/api/digital-marketing/staff', {
        method: 'POST',
        body: JSON.stringify({
          name: staffName,
          email: staffEmail,
          phone: staffPhone,
          password: staffPassword || undefined,
          category: staffCategory,
        }),
      });
      setShowAddStaff(false);
      setStaffName('');
      setStaffEmail('');
      setStaffPhone('');
      setStaffPassword('');
      setStaffCategory('digital_marketing');
      await load();
    } catch (err: any) {
      setStaffError(err?.message || 'Failed to create/link staff');
    } finally {
      setSavingStaff(false);
    }
  };

  const handleReview = async (decision: 'approved' | 'revision_needed') => {
    if (!reviewItem) return;
    setReviewing(true);
    try {
      await apiFetch(`/api/digital-marketing/requests/${reviewItem.id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision,
          adminFeedback: feedback,
        }),
      });
      setReviewItem(null);
      setFeedback('');
      await load();
    } finally {
      setReviewing(false);
    }
  };

  const reviewQueue = requests.filter((r) => r.status === 'admin_review');

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Admin — Digital Marketing Management</h1>
          <p className="text-sm text-slate-500">Add Digital Marketing staff, assign poster projects, and review final creatives.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setAdminError('');
              setResetConfirmText('');
              setShowResetModal(true);
            }}
            className="px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-sm font-semibold hover:bg-rose-100 flex items-center gap-1.5"
          >
            <Trash2 className="w-4 h-4" />
            Reset All Data
          </button>
          <button
            onClick={() => setShowAddStaff(true)}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 flex items-center gap-2"
          >
            <UserPlus className="w-4 h-4" />
            Add Digital Marketing Staff
          </button>
        </div>
      </div>

      {adminError && (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700 font-medium">
          {adminError}
        </div>
      )}

      {/* Notification Banner when Digital Marketer uploads */}
      {reviewQueue.length > 0 && (
        <div className="rounded-2xl bg-indigo-50 border border-indigo-200 px-4 py-3 flex items-center justify-between gap-3">
          <div className="text-sm font-semibold text-indigo-900">
            🔔 {reviewQueue.length} new {reviewQueue.length === 1 ? 'poster/video' : 'posters/videos'} uploaded by Digital Marketing waiting for your review.
          </div>
          <button
            type="button"
            onClick={() => setTab('review')}
            className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 shrink-0"
          >
            Review Now →
          </button>
        </div>
      )}
      {metaAds.length > 0 && (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 flex items-center justify-between gap-3">
          <div className="text-sm font-semibold text-emerald-900">
            🔔 {metaAds.length} Meta {metaAds.length === 1 ? 'Ad' : 'Ads'} ({metaAds.reduce((s, a) => s + (Number(a.leadsCount) || 0), 0)} leads) shared with Sales.
          </div>
          <button
            type="button"
            onClick={() => {
              const firstAd = metaAds[0];
              const owner = firstAd
                ? staff.find((s) =>
                    s.id === firstAd.createdByUid ||
                    (firstAd.createdByEmail && s.email.toLowerCase() === firstAd.createdByEmail.toLowerCase()) ||
                    (firstAd.createdByName && s.name.toLowerCase() === firstAd.createdByName.toLowerCase())
                  )
                : null;
              if (owner || staff[0]) {
                setSelectedStaff(owner || staff[0]);
                setProfileTab('meta_ads');
              }
            }}
            className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 shrink-0"
          >
            View Leads →
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setTab('assign')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 ${
            tab === 'assign' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <FolderKanban className="w-4 h-4" />
          Assign Projects ({requests.length})
        </button>
        <button
          onClick={() => setTab('review')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 ${
            tab === 'review' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Eye className="w-4 h-4" />
          Poster Review Queue ({reviewQueue.length})
        </button>
        <button
          onClick={() => setTab('staff')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 ${
            tab === 'staff' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Users className="w-4 h-4" />
          Digital Marketing Staff ({staff.length})
        </button>
      </div>

      {tab === 'assign' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleCreateProject} className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <h2 className="font-bold text-slate-900">Assign Project / Poster Task</h2>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Project Title *</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                placeholder="e.g. Weekend Salon 30% Off Poster"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Assign to Marketer</label>
                <select
                  value={assignedToUid}
                  onChange={(e) => setAssignedToUid(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="">Unassigned (Open)</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  <option>Offer</option>
                  <option>Festival</option>
                  <option>Merchant Promo</option>
                  <option>Event</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Deadline</label>
              <input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reference Image / Video (Max 20 MB)</label>
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-semibold cursor-pointer hover:bg-indigo-100">
                <Upload className="w-4 h-4" />
                <span>{uploadingRef ? 'Uploading...' : 'Choose Image / Video'}</span>
                <input type="file" accept="image/*,video/*" onChange={handleRefFile} className="hidden" />
              </label>
              {refUploadError && (
                <div className="mt-1 text-xs font-medium text-rose-600">{refUploadError}</div>
              )}
              {referenceImageUrl && (
                isVideoUrl(referenceImageUrl) ? (
                  <video src={referenceImageUrl} controls className="mt-2 max-h-32 rounded-xl border w-full" />
                ) : (
                  <img src={referenceImageUrl} alt="Ref" className="mt-2 max-h-28 rounded-xl border" />
                )
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Instructions & Poster Details</label>
              <textarea
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                rows={3}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                placeholder="Offer text, merchant name, colors, CTA..."
              />
            </div>
            <button
              type="submit"
              disabled={savingProject || uploadingRef}
              className="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <Send className="w-4 h-4" />
              {uploadingRef ? 'Waiting for upload...' : savingProject ? 'Assigning...' : 'Assign Project'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 font-bold text-slate-900">Active & Submitted Projects</div>
            {loading ? (
              <div className="p-8 text-center text-sm text-slate-400">Loading...</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {requests.map((r) => (
                  <div key={r.id} className="p-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      {r.finalPosterUrl || r.referenceImageUrl ? (
                        isVideoUrl(r.finalPosterUrl || r.referenceImageUrl) ? (
                          <video src={r.finalPosterUrl || r.referenceImageUrl} className="w-12 h-12 rounded-xl object-cover border" muted />
                        ) : (
                          <img src={r.finalPosterUrl || r.referenceImageUrl} alt={r.title} className="w-12 h-12 rounded-xl object-cover border" />
                        )
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400">
                          <ImageIcon className="w-5 h-5" />
                        </div>
                      )}
                      <div>
                        <div className="font-semibold text-sm text-slate-900">{r.title}</div>
                        <div className="text-xs text-slate-500">
                          Assigned: {r.assignedToName || 'Open'} • Source: {r.source}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
                        {r.status.replace('_', ' ')}
                      </span>
                      <button
                        onClick={() => {
                          setReviewItem(r);
                          setFeedback(r.adminFeedback || '');
                        }}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold hover:bg-slate-50"
                      >
                        View
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm(`Delete "${r.title}"?`)) return;
                          await apiFetch(`/api/digital-marketing/requests/${r.id}`, { method: 'DELETE' });
                          await load();
                        }}
                        className="p-1.5 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50"
                        title="Delete request"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'review' && (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
          {reviewQueue.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">No posters waiting for Admin review.</div>
          ) : (
            reviewQueue.map((r) => (
              <div key={r.id} className="p-5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  {r.finalPosterUrl && <img src={r.finalPosterUrl} alt={r.title} className="w-16 h-16 rounded-xl object-cover border" />}
                  <div>
                    <div className="font-bold text-slate-900">{r.title}</div>
                    <div className="text-xs text-slate-500">Submitted by {r.assignedToName || 'Digital Marketer'}</div>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setReviewItem(r);
                    setFeedback('');
                  }}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
                >
                  Review Side-by-Side
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'staff' && (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
          {staff.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">No Digital Marketing staff added yet.</div>
          ) : (
            staff.map((s) => (
              <div
                key={s.id}
                onClick={() => setSelectedStaff(s)}
                className="p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50"
              >
                <div>
                  <div className="font-semibold text-slate-900">{s.name}</div>
                  <div className="text-xs text-slate-500">{s.email} {s.phone ? `• ${s.phone}` : ''}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${s.category === 'sales' ? 'bg-indigo-100 text-indigo-700' : 'bg-emerald-100 text-emerald-700'}`}>
                    {s.category === 'sales' ? 'Field Manager' : 'Digital Marketing'}
                  </span>
                  <span className="text-xs font-semibold text-indigo-600">View Profile →</span>
                  {s.role !== 'field_manager' && s.role !== 'sales' && s.role !== 'admin' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setAdminError('');
                        setConfirmDeleteStaff(s);
                      }}
                      className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100"
                      title={`Remove ${s.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Full Staff Profile View (Work & Posters, Meta Ads & Leads, Attendance Log) */}
      {selectedStaff && (() => {
        const selEmail = String(selectedStaff.email || '').trim().toLowerCase();
        const selName = String(selectedStaff.name || '').trim().toLowerCase();
        const staffRequests = requests.filter((r) =>
          r.assignedToUid === selectedStaff.id ||
          (selEmail && String(r.assignedToEmail || '').trim().toLowerCase() === selEmail) ||
          (selName && String(r.assignedToName || '').trim().toLowerCase() === selName)
        );
        const staffMetaAds = metaAds.filter((a) =>
          a.createdByUid === selectedStaff.id ||
          (selEmail && (String(a.createdByEmail || '').trim().toLowerCase() === selEmail || String(a.createdByName || '').trim().toLowerCase() === selEmail)) ||
          (selName && String(a.createdByName || '').trim().toLowerCase() === selName)
        );
        const staffAttendance = attendanceLogs.filter((a) =>
          a.uid === selectedStaff.id ||
          (selEmail && (String(a.email || '').trim().toLowerCase() === selEmail || String(a.name || '').trim().toLowerCase() === selEmail)) ||
          (selName && String(a.name || '').trim().toLowerCase() === selName)
        );
        return (
        <div className="fixed inset-0 bg-slate-50 z-50 overflow-y-auto">
          <div className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between sticky top-0 z-10">
            <div>
              <div className="text-sm font-bold text-slate-900">
                {selectedStaff.name} — Digital Marketer Profile
              </div>
              <div className="text-xs text-slate-500">{selectedStaff.email}</div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedStaff(null)}
              className="px-4 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              ← Back to Admin
            </button>
          </div>

          <div className="max-w-6xl mx-auto p-6 space-y-6">
            {/* 3 KPI Grid Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <button
                type="button"
                onClick={() => setProfileTab('attendance')}
                className="text-left bg-white rounded-2xl border border-slate-200 p-5 hover:border-indigo-300 transition"
              >
                <div className="text-xs font-semibold text-slate-500 uppercase">Attendance (Latest)</div>
                <div className="text-lg font-bold text-slate-900 mt-1">
                  {staffAttendance[0]?.punchInAt
                    ? `In: ${new Date(staffAttendance[0].punchInAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true })}`
                    : 'Not Punched In'}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  Worked: {formatWorked(staffAttendance[0]?.punchInAt, staffAttendance[0]?.punchOutAt)} • {staffAttendance.length} logs
                </div>
              </button>
              <button
                type="button"
                onClick={() => setProfileTab('meta_ads')}
                className="text-left bg-white rounded-2xl border border-slate-200 p-5 hover:border-indigo-300 transition"
              >
                <div className="text-xs font-semibold text-slate-500 uppercase">Meta Ads &amp; Leads</div>
                <div className="text-lg font-bold text-emerald-700 mt-1">
                  {staffMetaAds.reduce((sum, a) => sum + (Number(a.leadsCount) || 0), 0)} Leads
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {staffMetaAds.length} Ads • ₹{staffMetaAds.reduce((sum, a) => sum + (Number(a.budget) || 0), 0)} Spend
                </div>
              </button>
              <button
                type="button"
                onClick={() => setProfileTab('works')}
                className="text-left bg-white rounded-2xl border border-slate-200 p-5 hover:border-indigo-300 transition"
              >
                <div className="text-xs font-semibold text-slate-500 uppercase">Works &amp; Posters</div>
                <div className="text-lg font-bold text-indigo-700 mt-1">
                  {staffRequests.filter((r) => r.status === 'approved' || r.status === 'admin_review').length} Done / {staffRequests.filter((r) => r.status !== 'approved' && r.status !== 'admin_review').length} Pending
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {staffRequests.length} total requests
                </div>
              </button>
            </div>

            {/* 3 Tabs */}
            <div className="flex gap-2 border-b border-slate-200 pb-2 flex-wrap">
              <button
                type="button"
                onClick={() => setProfileTab('works')}
                className={`px-4 py-2 rounded-xl text-sm font-semibold ${
                  profileTab === 'works' ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 border border-slate-200'
                }`}
              >
                Work &amp; Posters ({staffRequests.length})
              </button>
              <button
                type="button"
                onClick={() => setProfileTab('meta_ads')}
                className={`px-4 py-2 rounded-xl text-sm font-semibold ${
                  profileTab === 'meta_ads' ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 border border-slate-200'
                }`}
              >
                Meta Ads &amp; Leads ({staffMetaAds.length})
              </button>
              <button
                type="button"
                onClick={() => setProfileTab('attendance')}
                className={`px-4 py-2 rounded-xl text-sm font-semibold ${
                  profileTab === 'attendance' ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 border border-slate-200'
                }`}
              >
                Attendance Log ({staffAttendance.length})
              </button>
            </div>

            {/* Tab 1: Work & Posters (Admin/Developer + Sales) */}
            {profileTab === 'works' && (
              <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
                {staffRequests.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-400">No work or poster requests yet.</div>
                ) : (
                  staffRequests.map((r) => (
                    <div key={r.id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${r.source === 'admin' ? 'bg-purple-100 text-purple-700' : 'bg-indigo-100 text-indigo-700'}`}>
                            {r.source === 'admin' ? 'From Admin / Developer' : 'From Sales'}
                          </span>
                          <span className="font-bold text-slate-900 text-sm">{r.title}</span>
                          <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                            {r.status.replace('_', ' ')}
                          </span>
                        </div>
                        {r.details && <p className="text-xs text-slate-500">{r.details}</p>}
                        {!r.referenceImageUrl && <p className="text-xs text-amber-700">No reference photo attached. Sales can add it to the existing brief.</p>}
                        {r.referenceImageUrl && (
                          <div className="pt-2 flex items-center gap-3 flex-wrap">
                            <span className="text-[11px] font-semibold text-slate-500 uppercase">Reference:</span>
                            {isVideoUrl(r.referenceImageUrl) ? (
                              <video src={r.referenceImageUrl} controls className="max-h-28 rounded-xl border" />
                            ) : (
                              <a href={r.referenceImageUrl} target="_blank" rel="noreferrer">
                                <img src={r.referenceImageUrl} alt={`${r.title} reference`} className="max-h-24 rounded-xl border" />
                              </a>
                            )}
                          </div>
                        )}
                        {r.finalPosterUrl && (
                          <div className="pt-2 flex items-center gap-3 flex-wrap">
                            {isVideoUrl(r.finalPosterUrl) ? (
                              <video src={r.finalPosterUrl} controls className="max-h-36 rounded-xl border" />
                            ) : r.finalPosterUrl.startsWith('http') && !r.finalPosterUrl.includes('supabase') ? (
                              <a
                                href={r.finalPosterUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-semibold hover:bg-indigo-100"
                              >
                                Open Google Link →
                              </a>
                            ) : (
                              <img src={r.finalPosterUrl} alt={r.title} className="max-h-32 rounded-xl border" />
                            )}
                            <a
                              href={r.finalPosterUrl}
                              download={`${r.title.replace(/[^a-z0-9]/gi, '_')}_final`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Download Original
                            </a>
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Tab 2: Meta Ads & Leads */}
            {profileTab === 'meta_ads' && (
              <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
                {staffMetaAds.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-400">No Meta Ads logged yet.</div>
                ) : (
                  staffMetaAds.map((ad) => (
                    <div key={ad.id} className="p-5 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="font-bold text-slate-900 text-sm">{ad.adName}</div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                            Leads: {ad.leadsCount}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold">
                            Budget: ₹{ad.budget}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/digital-marketing/meta-ads/${ad.id}`, { method: 'DELETE' });
                              await load();
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-600 font-semibold hover:bg-rose-100"
                            title="Delete Meta Ad"
                          >
                            <Trash2 className="w-3 h-3" />
                            Delete
                          </button>
                        </div>
                      </div>
                      {ad.postUrl && (
                        <div className="space-y-1">
                          {isVideoUrl(ad.postUrl) ? (
                            <video src={ad.postUrl} controls className="max-h-40 rounded-xl border" />
                          ) : (
                            <img src={ad.postUrl} alt={ad.adName} className="max-h-36 rounded-xl border" />
                          )}
                          <a
                            href={ad.postUrl}
                            download={`${ad.adName.replace(/[^a-z0-9]/gi, '_')}_post`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Download Ad Post
                          </a>
                        </div>
                      )}
                      {ad.leadsText && (
                        <div className="space-y-1">
                          <pre className="text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100 whitespace-pre-wrap max-h-28 overflow-y-auto">
                            {ad.leadsText}
                          </pre>
                          <button
                            type="button"
                            onClick={() => {
                              const blob = new Blob([ad.leadsText || ''], { type: 'text/csv;charset=utf-8;' });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = `${ad.adName.replace(/[^a-z0-9]/gi, '_')}_leads.csv`;
                              a.click();
                              URL.revokeObjectURL(url);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Download Leads CSV
                          </button>
                        </div>
                      )}
                      {ad.screenshotUrl && (
                        <div className="space-y-1">
                          {/\.(png|jpe?g|gif|webp|bmp|svg)(\?|#|$)/i.test(ad.screenshotUrl) || /^data:image\//i.test(ad.screenshotUrl) ? (
                            <img src={ad.screenshotUrl} alt="Leads Attachment" className="max-h-32 rounded-xl border" />
                          ) : null}
                          <a
                            href={ad.screenshotUrl}
                            download={`${ad.adName.replace(/[^a-z0-9]/gi, '_')}_leads_file`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {/\.(png|jpe?g|gif|webp|bmp|svg)(\?|#|$)/i.test(ad.screenshotUrl) || /^data:image\//i.test(ad.screenshotUrl)
                              ? 'Download Screenshot'
                              : 'View / Download Leads File'}
                          </a>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Tab 3: Attendance Log */}
            {profileTab === 'attendance' && (
              <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
                {staffAttendance.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-400">No attendance logs yet.</div>
                ) : (
                  staffAttendance.map((a) => (
                    <div key={a.id} className="p-4 flex items-center justify-between text-sm">
                      <div>
                        <div className="font-semibold text-slate-900">{a.date}</div>
                        <div className="text-xs text-slate-500">{a.name}</div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-right text-xs space-y-0.5">
                          <div className="text-emerald-700 font-semibold">
                            Start Time (Punch In): {a.punchInAt ? new Date(a.punchInAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }) : '—'}
                          </div>
                          <div className="text-rose-700 font-semibold">
                            Ending Time (Punch Out): {a.punchOutAt ? new Date(a.punchOutAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }) : '—'}
                          </div>
                          <div className="text-indigo-700 font-bold">
                            Worked: {formatWorked(a.punchInAt, a.punchOutAt)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/digital-marketing/attendance/${a.id}`, { method: 'DELETE' });
                            await load();
                          }}
                          className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100"
                          title="Delete Attendance Log"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
        );
      })()}

      {/* Add Staff Modal */}
      {showAddStaff && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleAddStaff} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Add / Link Staff</h2>
            {staffError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs px-3 py-2">
                {staffError}
              </div>
            )}
            <input
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              required
              placeholder="Full Name"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              type="email"
              value={staffEmail}
              onChange={(e) => setStaffEmail(e.target.value)}
              required
              placeholder="Email Address"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              type="password"
              value={staffPassword}
              onChange={(e) => setStaffPassword(e.target.value)}
              placeholder="Password (leave blank to link existing account)"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAddStaff(false)} className="px-4 py-2 rounded-xl border text-sm">
                Cancel
              </button>
              <button type="submit" disabled={savingStaff} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold">
                {savingStaff ? 'Creating...' : 'Create Staff'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Side-by-Side Review Modal */}
      {reviewItem && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">{reviewItem.title}</h2>
              <button onClick={() => setReviewItem(null)} className="text-sm text-slate-400 hover:text-slate-600">
                Close
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="border rounded-xl p-3 space-y-2">
                <div className="text-xs font-semibold text-slate-500 uppercase">Sales / Admin Brief</div>
                <p className="text-sm text-slate-700">{reviewItem.details || 'No details'}</p>
                {reviewItem.referenceImageUrl && (
                  <img src={reviewItem.referenceImageUrl} alt="Reference" className="rounded-xl max-h-60 object-contain border" />
                )}
              </div>
              <div className="border rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-slate-500 uppercase">Digital Marketer Final Media</div>
                  {reviewItem.finalPosterUrl && (
                    <a
                      href={reviewItem.finalPosterUrl}
                      download={`${reviewItem.title.replace(/[^a-z0-9]/gi, '_')}_final`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold hover:bg-indigo-100"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download Original
                    </a>
                  )}
                </div>
                {reviewItem.finalPosterUrl ? (
                  isVideoUrl(reviewItem.finalPosterUrl) ? (
                    <video src={reviewItem.finalPosterUrl} controls className="rounded-xl max-h-60 w-full border" />
                  ) : (
                    <img src={reviewItem.finalPosterUrl} alt="Final Poster" className="rounded-xl max-h-60 object-contain border" />
                  )
                ) : (
                  <div className="text-xs text-slate-400 py-8 text-center">Not uploaded yet</div>
                )}
                {reviewItem.caption && <p className="text-xs text-slate-600">Caption: {reviewItem.caption}</p>}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Admin Feedback (for revision)</label>
              <input
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                placeholder="Optional feedback..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => handleReview('revision_needed')}
                disabled={reviewing}
                className="px-4 py-2 rounded-xl bg-amber-100 text-amber-800 text-sm font-semibold flex items-center gap-1.5"
              >
                <RotateCcw className="w-4 h-4" />
                Request Revision
              </button>
              <button
                onClick={() => handleReview('approved')}
                disabled={reviewing}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                Approve Poster
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Staff Modal */}
      {confirmDeleteStaff && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Remove Staff Account</h2>
            <p className="text-sm text-slate-600">
              Permanently remove <strong>{confirmDeleteStaff.name}</strong> ({confirmDeleteStaff.email}) from Digital Marketing and Supabase Auth?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingStaff}
                onClick={() => setConfirmDeleteStaff(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingStaff}
                onClick={async () => {
                  setDeletingStaff(true);
                  setAdminError('');
                  try {
                    await apiFetch(`/api/digital-marketing/staff/${confirmDeleteStaff.id}`, { method: 'DELETE' });
                    if (selectedStaff?.id === confirmDeleteStaff.id) setSelectedStaff(null);
                    setConfirmDeleteStaff(null);
                    await load();
                  } catch (err: any) {
                    setAdminError(err?.message || 'Failed to remove staff account');
                    setConfirmDeleteStaff(null);
                  } finally {
                    setDeletingStaff(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 disabled:opacity-50"
              >
                {deletingStaff ? 'Removing...' : 'Remove Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Reset All DM Data Modal */}
      {showResetModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 space-y-4">
            <h2 className="text-lg font-bold text-rose-700">Reset All Digital Marketing Data</h2>
            <p className="text-sm text-slate-600">
              This will permanently delete all poster requests, Meta Ads &amp; leads, attendance logs, notifications, and uploaded Digital Marketing files. Type <strong>RESET</strong> to confirm.
            </p>
            <input
              value={resetConfirmText}
              onChange={(e) => setResetConfirmText(e.target.value)}
              placeholder="Type RESET"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={resettingAll}
                onClick={() => setShowResetModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resettingAll || resetConfirmText.trim().toUpperCase() !== 'RESET'}
                onClick={async () => {
                  setResettingAll(true);
                  setAdminError('');
                  try {
                    await apiFetch('/api/digital-marketing/admin/clear-all', {
                      method: 'POST',
                      body: JSON.stringify({ confirm: 'CLEAR_DM_DATA' }),
                    });
                    setShowResetModal(false);
                    setResetConfirmText('');
                    setSelectedStaff(null);
                    await load();
                  } catch (err: any) {
                    setAdminError(err?.message || 'Failed to clear Digital Marketing data');
                    setShowResetModal(false);
                  } finally {
                    setResettingAll(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 disabled:opacity-50"
              >
                {resettingAll ? 'Clearing...' : 'Confirm Clear All'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminDigitalMarketing;
