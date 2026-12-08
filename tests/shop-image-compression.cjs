const assert = require('node:assert/strict');
const sharp = require('sharp');
const { compressShopImage } = require('../backend/shop-image-compression.cjs');
(async () => {
  const raw = require('crypto').randomBytes(2400 * 3200 * 3);
  const source = await sharp(raw, { raw: { width: 2400, height: 3200, channels: 3 } }).png().toBuffer();
  const result = await compressShopImage(source, 'image/png');
  assert.equal(result.changed, true);
  assert.equal(result.mimeType, 'image/webp');
  assert.ok(result.buffer.length < source.length * .9);
  const metadata = await sharp(result.buffer).metadata();
  assert.equal(metadata.width, 1200); assert.equal(metadata.height, 1600);
  const small = await sharp({ create: { width: 50, height: 80, channels: 4, background: '#00000000' } }).png().toBuffer();
  assert.deepEqual(await compressShopImage(small, 'image/png'), { buffer: small, mimeType: 'image/png', changed: false });
  const svg = Buffer.from('<svg/>');
  assert.equal((await compressShopImage(svg, 'image/svg+xml')).buffer, svg);
  console.log('Shop image compression: size reduction, aspect ratio, small files and non-photo formats passed.');
})().catch(error => { console.error(error); process.exit(1); });
