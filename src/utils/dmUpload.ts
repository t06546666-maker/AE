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
