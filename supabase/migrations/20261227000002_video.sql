-- Vidéos (Reels, TikTok, vidéos LinkedIn et X) : stockage, durée et options par réseau
update storage.buckets
set file_size_limit = 52428800, -- 50 Mo : limite par fichier de l'offre Supabase gratuite
    allowed_mime_types = array['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime']
where id = 'post-media';

alter table public.post_media add column if not exists duration_seconds numeric;

-- Options propres au réseau de la publication (TikTok : interactions et consentement ; Facebook : Reel)
alter table public.posts add column if not exists platform_options jsonb not null default '{}';
