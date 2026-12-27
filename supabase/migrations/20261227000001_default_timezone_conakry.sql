-- Public et clients en Guinée : fuseau par défaut Africa/Conakry (GMT, sans heure d'été)
alter table public.owner_settings alter column timezone set default 'Africa/Conakry';
