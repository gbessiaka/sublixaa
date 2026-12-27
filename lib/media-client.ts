// Outils navigateur pour les médias (images et vidéos) avant leur envoi dans le stockage

export type MediaProbe = { width: number | null; height: number | null; durationSeconds: number | null };

export const IMAGE_TYPES = ["image/jpeg", "image/png"];
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export function isVideoFile(file: File): boolean {
  return file.type.startsWith("video/");
}

export function extensionFor(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "video/mp4") return "mp4";
  if (mime === "video/quicktime") return "mov";
  return "jpg";
}

// Dimensions d'une image
async function probeImage(file: File): Promise<MediaProbe> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height, durationSeconds: null };
    bitmap.close();
    return size;
  } catch {
    return { width: null, height: null, durationSeconds: null };
  }
}

// Dimensions et durée d'une vidéo, lues par le navigateur (sans l'envoyer)
function probeVideo(file: File): Promise<MediaProbe> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    const done = (probe: MediaProbe) => {
      URL.revokeObjectURL(url);
      resolve(probe);
    };
    video.preload = "metadata";
    video.onloadedmetadata = () =>
      done({
        width: video.videoWidth || null,
        height: video.videoHeight || null,
        durationSeconds: Number.isFinite(video.duration) ? Math.round(video.duration * 10) / 10 : null,
      });
    video.onerror = () => done({ width: null, height: null, durationSeconds: null });
    video.src = url;
  });
}

export function probeMedia(file: File): Promise<MediaProbe> {
  return isVideoFile(file) ? probeVideo(file) : probeImage(file);
}

// Vertical (9:16 environ) : condition des Reels et de TikTok
export function isVertical(probe: { width: number | null; height: number | null }): boolean {
  return Boolean(probe.width && probe.height && probe.height > probe.width);
}

export function formatDuration(seconds: number | null): string {
  if (seconds == null) return "?";
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
