import { createHash, randomUUID } from 'node:crypto';
import { AppError, requireValue, text, id } from './domain.mjs';

export function createBunny(config, request = fetch) {
  async function call(path, options = {}) {
    requireValue(config.streamLibrary && config.streamKey && config.streamHost, 'Video hosting is not configured yet.', 503);
    const response = await request(`https://video.bunnycdn.com/library/${encodeURIComponent(config.streamLibrary)}/videos${path}`, {
      ...options, signal: AbortSignal.timeout(30000), headers: { AccessKey: config.streamKey, 'Content-Type': 'application/json', ...options.headers },
    });
    if (!response.ok) throw new AppError(502, 'Bunny.net could not complete the request. Please retry.');
    return response.status === 204 ? {} : response.json();
  }
  return {
    configured: Boolean(config.storageZone && config.storageKey && config.storageHost),
    videoConfigured: Boolean(config.streamLibrary && config.streamKey && config.streamHost),
    async createVideo(title) {
      const video = await call('', { method: 'POST', body: JSON.stringify({ title: text(title, 'Video title', 160) }) });
      const videoId = id(video.guid);
      const expires = Math.floor(Date.now() / 1000) + 6 * 3600;
      const signature = createHash('sha256').update(`${config.streamLibrary}${config.streamKey}${expires}${videoId}`).digest('hex');
      return { videoId, libraryId: String(config.streamLibrary), expires, signature,
        endpoint: 'https://video.bunnycdn.com/tusupload', videoUrl: `https://${config.streamHost}/${videoId}/playlist.m3u8` };
    },
    async videoStatus(videoId) {
      const result = await call(`/${id(videoId)}`);
      return { status: result.status, encodeProgress: result.encodeProgress || 0, durationSeconds: result.length || 0 };
    },
    async uploadPdf(base64) {
      requireValue(config.storageZone && config.storageKey && config.storageHost, 'PDF hosting is not configured yet.', 503);
      requireValue(typeof base64 === 'string' && base64.length <= 14000000 && /^[A-Za-z0-9+/]*={0,2}$/.test(base64), 'Invalid PDF upload.');
      const buffer = Buffer.from(base64, 'base64');
      requireValue(buffer.length > 0 && buffer.length <= 10 * 1024 * 1024 && buffer.subarray(0, 5).toString() === '%PDF-', 'Choose a PDF smaller than 10 MB.');
      const fileName = `notes/${randomUUID()}.pdf`;
      const endpoint = config.storageEndpoint || 'storage.bunnycdn.com';
      requireValue(/^(?:[a-z]{2}\.)?storage\.bunnycdn\.com$/.test(endpoint), 'Invalid Bunny storage region endpoint.', 503);
      const response = await request(`https://${endpoint}/${encodeURIComponent(config.storageZone)}/${fileName}`, {
        method: 'PUT', headers: { AccessKey: config.storageKey, 'Content-Type': 'application/pdf' }, body: buffer, signal: AbortSignal.timeout(90000),
      });
      if (!response.ok) throw new AppError(502, 'Bunny.net could not upload this PDF. Please retry.');
      return { pdfUrl: `https://${config.storageHost}/${fileName}` };
    },
  };
}
