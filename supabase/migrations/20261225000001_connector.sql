-- Connecteur de réseaux sociaux (Zernio) : chaque client a un « profil » chez le connecteur.
-- Les comptes connectés par ce biais n'ont aucun jeton chez nous (metadata.connector = 'zernio').
alter table public.clients add column if not exists connector_profile_id text;
