"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { ActionState } from "@/components/form-status";
import { Button } from "@/components/ui/button";
import type { Dictionary } from "@/lib/i18n";
import { interpolate } from "@/lib/i18n";
import { IMAGE_TYPES, MAX_IMAGE_BYTES, extensionFor, formatDuration, isVideoFile, probeMedia } from "@/lib/media-client";
import { MAX_VIDEO_BYTES, VIDEO_TYPES } from "@/lib/network-rules";
import { createClient } from "@/lib/supabase/client";

type MediaItem = { id: string; url: string | null; mime_type: string; size_bytes: number; duration_seconds: number | null };

// F-20 : images ou vidéo envoyées directement dans Supabase Storage (dossier du propriétaire), puis enregistrées
export function MediaManager({
  t,
  ownerId,
  postId,
  media,
  locked,
  register,
  remove,
}: {
  t: Dictionary;
  ownerId: string;
  postId: string;
  media: MediaItem[];
  locked: boolean;
  register: (m: {
    storagePath: string;
    mimeType: string;
    sizeBytes: number;
    width: number | null;
    height: number | null;
    durationSeconds: number | null;
  }) => Promise<ActionState>;
  remove: (mediaId: string) => Promise<void>;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [, startTransition] = useTransition();

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setUploading(true);
    const supabase = createClient();
    const hasVideo = media.some((m) => m.mime_type.startsWith("video/"));
    try {
      for (const file of Array.from(files)) {
        const video = isVideoFile(file);
        // Une vidéo se publie seule, sans image
        if ((video && (media.length > 0 || files.length > 1)) || (!video && hasVideo)) {
          setError(t.video.onlyOne);
          continue;
        }
        if (video ? !VIDEO_TYPES.includes(file.type) || file.size > MAX_VIDEO_BYTES : !IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES) {
          setError(video ? t.video.tooLarge : t.post.errors.upload);
          continue;
        }
        const path = `${ownerId}/${postId}/${crypto.randomUUID()}.${extensionFor(file.type)}`;
        const { error: upError } = await supabase.storage.from("post-media").upload(path, file, { contentType: file.type });
        if (upError) {
          setError(`${t.post.errors.upload} (${upError.message})`);
          continue;
        }
        const probe = await probeMedia(file);
        const result = await register({ storagePath: path, mimeType: file.type, sizeBytes: file.size, ...probe });
        if (result?.error) setError(result.error);
      }
    } finally {
      setUploading(false);
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {media.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t.post.noMedia}</p>
      ) : (
        <ul className="flex flex-wrap gap-3">
          {media.map((m) => (
            <li key={m.id} className="flex flex-col items-center gap-1">
              {m.url &&
                (m.mime_type.startsWith("video/") ? (
                  <video src={m.url} controls playsInline preload="metadata" className="max-h-72 rounded-xl bg-black" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.url} alt="" className="size-28 rounded-md border object-cover" />
                ))}
              <span className="text-xs text-muted-foreground">
                {m.mime_type.startsWith("video/")
                  ? interpolate(t.video.infoShort, { duration: formatDuration(m.duration_seconds), size: (m.size_bytes / 1024 / 1024).toFixed(1) })
                  : `${m.mime_type.replace("image/", "").toUpperCase()} · ${(m.size_bytes / 1024 / 1024).toFixed(1)} Mo`}
              </span>
              {!locked && (
                <Button type="button" variant="ghost" size="sm" onClick={() => startTransition(() => remove(m.id))}>
                  {t.post.removeImage}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!locked && (
        <label className="flex w-fit cursor-pointer flex-col gap-1 text-sm">
          <span className="font-medium">{uploading ? t.post.uploading : t.post.addImages}</span>
          <input
            type="file"
            accept={[...IMAGE_TYPES, ...VIDEO_TYPES].join(",")}
            multiple
            disabled={uploading}
            onChange={(e) => {
              void onFiles(e.target.files);
              e.target.value = "";
            }}
            className="text-sm"
          />
        </label>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
