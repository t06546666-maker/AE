const sharp = require('sharp');

// Keep original artwork and aspect ratio; never crop a shop photo or poster.
async function compressShopImage(buffer, mimeType) {
  const original = { buffer, mimeType, changed: false };
  if (!Buffer.isBuffer(buffer) || buffer.length <= 180 * 1024) return original;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) return original;
  const metadata = await sharp(buffer, { limitInputPixels: 50000000 }).metadata();
  if ((metadata.pages || 1) > 1) return original;
  const maxDimension = Math.max(metadata.width, metadata.height) / Math.min(metadata.width, metadata.height) > 1.7 ? 1920 : 1600;
  let output;
  for (const quality of [84, 78, 72]) {
    output = await sharp(buffer, { limitInputPixels: 50000000 }).rotate()
      .resize(maxDimension, maxDimension, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality, effort: 4 }).toBuffer();
    if (output.length <= 250 * 1024) break;
  }
  if (output.length >= buffer.length * 0.9) return original;
  return { buffer: output, mimeType: 'image/webp', changed: true };
}

async function optimizeShopUpload(file) {
  const result = await compressShopImage(file.buffer, file.mimetype);
  return { ...file, buffer: result.buffer, mimetype: result.mimeType, size: result.buffer.length };
}

module.exports = { compressShopImage, optimizeShopUpload };
