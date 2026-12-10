import { apiFetch } from '../api';

export const MAX_DM_FILE_BYTES = 20 * 1024 * 1024;

export function isVideoUrl(url?: string) {
  if (!url) return false;
  return /^data:video\//i.test(url) || /\.(mp4|webm|mov|m4v|avi)(\?|#|$)/i.test(url);
}

export async function uploadDigitalMarketingMedia(file: File): Promise<string> {
  if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
    throw new Error('Please select an image or video file.');
  }
  if (file.size > MAX_DM_FILE_BYTES) {
    throw new Error('File size must be 20 MB or less.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
  const res = await apiFetch<{ url: string }>('/api/digital-marketing/upload', {
    method: 'POST',
    body: JSON.stringify({ dataUrl, fileName: file.name, mimeType: file.type }),
  });
  return res.url;
}
