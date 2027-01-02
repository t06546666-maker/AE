import React, { useEffect, useState } from 'react';
import { Send, Image as ImageIcon, Upload, Download } from 'lucide-react';
import { apiFetch } from '../api';
import { uploadDigitalMarketingMedia, isVideoUrl } from '../utils/dmUpload';

interface MetaAd {
  id: string;
  adName: string;
  budget: number;
  leadsCount: number;
  leadsText?: string;
  screenshotUrl?: string;
  createdByName?: string;
  createdAt: string;
}

interface PosterRequest {
  id: string;
  title: string;
  category: string;
  platforms: string[];
  details: string;
  deadline: string;
  referenceImageUrl?: string;
  finalPosterUrl?: string;
  status: string;
  createdAt: string;
}

export const SalesPosterRequests: React.FC = () => {
  const [requests, setRequests] = useState<PosterRequest[]>([]);
  const [metaAds, setMetaAds] = useState<MetaAd[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'given_work' | 'accepted'>('all');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Offer');
  const [platforms, setPlatforms] = useState<string[]>(['Instagram', 'WhatsApp']);
  const [details, setDetails] = useState('');
  const [deadline, setDeadline] = useState('');
  const [referenceImageUrl, setReferenceImageUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [repairingId, setRepairingId] = useState('');

  const load = async () => {
    try {
      const [reqRes, adsRes] = await Promise.all([
        apiFetch<{ requests: PosterRequest[] }>('/api/digital-marketing/requests'),
        apiFetch<{ ads: MetaAd[] }>('/api/digital-marketing/meta-ads').catch(() => ({ ads: [] })),
      ]);
      setRequests(reqRes.requests || []);
      setMetaAds((adsRes.ads || []).filter((ad: any) => ad.sharedTo === 'sales_and_admin'));
    } catch {
      setRequests([]);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const repairReference = async (id: string, file?: File) => {
    if (!file) return;
    setRepairingId(id); setSubmitError('');
    try {
      const url = await uploadDigitalMarketingMedia(file);
      await apiFetch(`/api/digital-marketing/requests/${encodeURIComponent(id)}/reference`, {method:'PATCH',body:JSON.stringify({referenceImageUrl:url})});
      await load();
    } catch (error) { setSubmitError(error instanceof Error ? error.message : 'Could not attach photo. Please retry.'); }
    finally { setRepairingId(''); }
  };

  const togglePlatform = (p: string) => {
    setPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  };

  const uploadReference = async (file: File) => {
    setSelectedFile(file);
    setReferenceImageUrl('');
    setUploadError('');
    setUploading(true);
    try {
      const url = await uploadDigitalMarketingMedia(file);
      setReferenceImageUrl(url);
    } catch (err: any) {
      setUploadError(err?.message || 'Upload failed. Please try again.');
    } finally {
      setUploading(false);
    }
  };
  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await uploadReference(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || uploading || uploadError || (selectedFile && !referenceImageUrl)) return;
    setSubmitError('');
    setSubmitting(true);
    try {
      await apiFetch('/api/digital-marketing/requests', {
        method: 'POST',
        body: JSON.stringify({
          title,
          category,
          platforms,
          details,
          deadline,
          referenceImageUrl,
        }),
      });
      setTitle('');
      setDetails('');
      setDeadline('');
      setReferenceImageUrl('');
      setSelectedFile(null);
      setUploadError('');
      await load();
    } catch (err: any) {
      setSubmitError(err?.message || 'Could not submit request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Sales Poster Requests & Asset Upload</h1>
        <p className="text-sm text-slate-500">Upload reference images and poster details for Digital Marketing & Admin review.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleSubmit} className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <h2 className="font-bold text-slate-900">Upload Poster Brief</h2>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Campaign Title *</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              placeholder="e.g. Diwali Mega Offer"
            />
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
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Platforms</label>
            <div className="flex gap-2 flex-wrap">
              {['Instagram', 'WhatsApp', 'Facebook'].map((p) => (
                <button
                  type="button"
                  key={p}
                  onClick={() => togglePlatform(p)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                    platforms.includes(p) ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Reference Image / Video (Max 20 MB)</label>
            <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-semibold cursor-pointer hover:bg-indigo-100">
              <Upload className="w-4 h-4" />
              <span>{uploading ? 'Uploading...' : 'Choose Image / Video'}</span>
              <input type="file" accept="image/*,video/*" onChange={handleFile} className="hidden" />
            </label>
            {uploadError && (
              <div className="mt-1 text-xs font-medium text-rose-600" role="alert">{uploadError} {selectedFile && <button type="button" onClick={() => void uploadReference(selectedFile)} disabled={uploading}>Retry upload</button>}</div>
            )}
            {selectedFile && <div className="mt-1 text-xs">{selectedFile.name} · {uploading ? 'Uploading…' : referenceImageUrl ? 'Attached' : 'Not attached'} <button type="button" disabled={uploading} onClick={() => { setSelectedFile(null); setReferenceImageUrl(''); setUploadError(''); }}>Remove attachment</button></div>}
            {referenceImageUrl && (
              isVideoUrl(referenceImageUrl) ? (
                <video src={referenceImageUrl} controls className="mt-2 max-h-32 rounded-xl border w-full" />
              ) : (
                <img src={referenceImageUrl} alt="Ref" className="mt-2 max-h-28 rounded-xl border" />
              )
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Poster Copy & Details</label>
            <textarea
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              rows={3}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              placeholder="Text to include, offer %, shop name..."
            />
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
          {submitError && (
            <div className="text-xs font-medium text-rose-600">{submitError}</div>
          )}
          <button
            type="submit"
            disabled={submitting || uploading || !!uploadError || !!(selectedFile && !referenceImageUrl)}
            className="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <Send className="w-4 h-4" />
            {uploading ? 'Waiting for upload...' : submitting ? 'Submitting...' : 'Submit to Digital Marketing'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-900">Submitted Requests</span>
            <div className="flex gap-1.5 flex-wrap">
              {[
                { key: 'all', label: `All (${requests.length})` },
                { key: 'pending', label: `Pending (${requests.filter((r) => r.status === 'pending').length})` },
                {
                  key: 'given_work',
                  label: `Given Work (${requests.filter((r) => ['assigned', 'in_design', 'admin_review', 'revision_needed'].includes(r.status)).length})`,
                },
                { key: 'accepted', label: `Accepted (${requests.filter((r) => r.status === 'approved').length})` },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setStatusFilter(t.key as any)}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold transition ${
                    statusFilter === t.key ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {requests
              .filter((r) => {
                if (statusFilter === 'pending') return r.status === 'pending';
                if (statusFilter === 'given_work') return ['assigned', 'in_design', 'admin_review', 'revision_needed'].includes(r.status);
                if (statusFilter === 'accepted') return r.status === 'approved';
                return true;
              })
              .length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">No poster requests in this tab.</div>
            ) : (
              requests
                .filter((r) => {
                  if (statusFilter === 'pending') return r.status === 'pending';
                  if (statusFilter === 'given_work') return ['assigned', 'in_design', 'admin_review', 'revision_needed'].includes(r.status);
                  if (statusFilter === 'accepted') return r.status === 'approved';
                  return true;
                })
                .map((r) => (
                <div key={r.id} className="p-4 flex items-center justify-between gap-4 flex-wrap">
                  {!r.referenceImageUrl && <label className="text-xs text-indigo-700 cursor-pointer">{repairingId===r.id ? 'Attaching photo…' : 'No reference attached · Add photo'}<input type="file" className="hidden" accept="image/*,video/*" disabled={!!repairingId} onChange={e=>{void repairReference(r.id,e.target.files?.[0]);e.target.value='';}} /></label>}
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
                      <div className="text-xs text-slate-500">{r.category} • {r.platforms?.join(', ')}</div>
                    </div>
                  </div>
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
                    {r.status.replace('_', ' ')}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Meta Ads Leads from Digital Marketing */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <span className="font-bold text-slate-900">
            🔔 Meta Ads Leads from Digital Marketing ({metaAds.reduce((s, a) => s + (Number(a.leadsCount) || 0), 0)} Leads)
          </span>
        </div>
        <div className="divide-y divide-slate-100">
          {metaAds.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-400">No Meta Ads leads shared yet.</div>
          ) : (
            metaAds.map((ad) => (
              <div key={ad.id} className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-sm text-slate-900">{ad.adName}</div>
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                    Leads: {ad.leadsCount}
                  </span>
                </div>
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
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100"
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
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200"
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
      </div>
    </div>
  );
};

export default SalesPosterRequests;
