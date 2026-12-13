const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

export function sniffImage(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }
  if (buffer[0] === 0x89 && buffer.toString('ascii', 1, 4) === 'PNG') {
    return { ext: 'png', contentType: 'image/png' };
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return { ext: 'webp', contentType: 'image/webp' };
  }
  return null;
}

/** First file part named "file" from a multipart body. Binary-safe. */
export function extractMultipartFile(buffer, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(String(contentType || ''));
  if (!match) {
    const err = new Error('Upload must be multipart form data.');
    err.status = 400;
    throw err;
  }
  const boundary = Buffer.from(`--${match[1] || match[2]}`, 'utf8');
  let cursor = 0;
  while (cursor < buffer.length) {
    const start = buffer.indexOf(boundary, cursor);
    if (start === -1) break;
    let partStart = start + boundary.length;
    if (buffer.subarray(partStart, partStart + 2).toString('utf8') === '--') break;
    if (buffer.subarray(partStart, partStart + 2).toString('utf8') === '\r\n') partStart += 2;
    const next = buffer.indexOf(boundary, partStart);
    if (next === -1) break;
    let partEnd = next;
    if (buffer.subarray(partEnd - 2, partEnd).toString('utf8') === '\r\n') partEnd -= 2;
    const part = buffer.subarray(partStart, partEnd);
    const sep = part.indexOf(Buffer.from('\r\n\r\n'));
    cursor = next;
    if (sep === -1) continue;
    const head = part.subarray(0, sep).toString('utf8');
    if (!/name="file"|name=file\b/i.test(head)) continue;
    return part.subarray(sep + 4);
  }
  const err = new Error('Choose an image file to upload.');
  err.status = 400;
  throw err;
}

export function assertImageUpload(buffer) {
  if (!buffer || !buffer.length) {
    const err = new Error('Choose an image file to upload.');
    err.status = 400;
    throw err;
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    const err = new Error('Image is over 3 MB. Resize it and try again.');
    err.status = 413;
    throw err;
  }
  const sniffed = sniffImage(buffer);
  if (!sniffed) {
    const err = new Error('Upload a PNG, JPEG, or WebP image.');
    err.status = 400;
    throw err;
  }
  return sniffed;
}

export { MAX_IMAGE_BYTES };
