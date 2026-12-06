-- Key rotation: each stored secret records which encryption key made it.
-- Version 1 is the original KEY_ENCRYPTION_SECRET. A later version n uses KEY_ENCRYPTION_SECRET_V<n>,
-- and KEY_ENCRYPTION_VERSION says which version new secrets use. See SECURITY.md and scripts/reencrypt-keys.mjs.
alter table public.provider_key_secrets
  add column key_version smallint not null default 1 check (key_version >= 1);
alter table public.publishing_target_secrets
  add column key_version smallint not null default 1 check (key_version >= 1);
