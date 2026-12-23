import { apiFetch } from '../api';

export const MAX_DM_FILE_BYTES = 20 * 1024 * 1024;

export function isVideoUrl(url?: string) {
  if (!url) return false;
  return /^data:video\//i.test(url) || /\.(mp4|webm|mov|m4v|avi)(\?|#|$)/i.test(url);
}

const ALLOWED_DOC_EXT_RE = /\.(pdf|csv|xls|xlsx|doc|docx)$/i;
const DOC_MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  csv: 'text/csv',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
const ALLOWED_DOC_MIMES = new Set(Object.values(DOC_MIME_BY_EXT));

export function isImageUrl(url?: string) {
  if (!url) return false;
  return /^data:image\//i.test(url) || /\.(png|jpe?g|gif|webp|bmp|svg)(\?|#|$)/i.test(url);
}

export async function uploadDigitalMarketingMedia(file: File): Promise<string> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const isMedia = file.type.startsWith('image/') || file.type.startsWith('video/');
  const isDoc = ALLOWED_DOC_MIMES.has(file.type) || ALLOWED_DOC_EXT_RE.test(file.name);
  if (!isMedia && !isDoc) {
    throw new Error('Please select an image, video, PDF, CSV, Excel, or Word file.');
  }
  if (file.size > MAX_DM_FILE_BYTES) {
    throw new Error('File size must be 20 MB or less.');
  }
  const mimeType = file.type || DOC_MIME_BY_EXT[ext] || 'application/octet-stream';

  // Prefer direct signed upload to Supabase Storage to bypass Vercel's 4.5 MB body limit.
  try {
    const ticket = await apiFetch<{ signedUrl: string; publicUrl: string; mimeType?: string }>(
      '/api/digital-marketing/upload-url',
      {
        method: 'POST',
        body: JSON.stringify({ fileName: file.name, mimeType, size: file.size }),
      },
    );
    if (ticket?.signedUrl && ticket?.publicUrl) {
      const putRes = await fetch(ticket.signedUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': ticket.mimeType || mimeType,
          'x-upsert': 'false',
        },
        body: file,
      });
      if (!putRes.ok) {
        const msg = await putRes.text().catch(() => '');
        throw new Error(msg || `Direct storage upload failed (HTTP ${putRes.status}).`);
      }
      return ticket.publicUrl;
    }
  } catch (err: any) {
    // Fall back to server proxy only if the signed-URL endpoint is unavailable (404/503) or file fits under 4 MB.
    const status = Number(err?.status || 0);
    if (status && status !== 404 && status !== 503) {
      throw err;
    }
    if (file.size > 4 * 1024 * 1024) {
      throw new Error(err?.message || 'File is too large for fallback upload. Please try again.');
    }
  }

  const res = await apiFetch<{ url: string }>('/api/digital-marketing/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
      'X-Mime-Type': mimeType,
    },
    body: file,
  });
  return res.url;
}
