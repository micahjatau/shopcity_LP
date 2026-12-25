# P5 WhatsApp template-binding backup/restore plan

## Scope

Migration `20261221124858_p5_whatsapp_template_contract` is additive. It adds nullable template metadata/contract columns and a `enabled BOOLEAN NOT NULL DEFAULT false` column to `WhatsAppTemplateBinding`, plus format/hash/JSON-shape checks. It does not update or backfill rows, create tenant integrations, enable dispatch, or store credentials/message content. No prior migration is edited.

## P5 local verification boundary

- Apply only to a newly created task-owned disposable PostgreSQL instance containing synthetic data.
- Before application, capture database identity and migration status, then create a custom-format backup of the disposable baseline.
- Verify the new migration checksum/status and catalog columns/constraints after application. Verify existing P1–P4 synthetic fixtures and migration history remain unchanged.
- Restore the post-migration disposable backup to a separate database on the same task-owned instance and compare normalized schema, migration history and synthetic row counts. Remove only the exact P5-owned container, network and volume; retain only synthetic backup artifacts in the external checkpoint with recorded SHA-256 values.
- Do not use shared, Preview or Production URLs, credentials, Supabase projects, or databases. No account data or provider requests are part of the proof.

## Rollback and recovery

The P5 migration is not edited after application. Runtime rollback is to keep `WHATSAPP_ENABLED`, tenant integration, tenant dispatch control, and template bindings disabled. If a shared deployment is separately authorized in the future, take and validate an environment-specific pre-apply backup, rehearse restore, review row volume/locks, and use an additive forward fix; do not drop the new columns or template evidence. No shared apply or rollback is authorized by this plan.

## Evidence status

The pre-apply plan was recorded in `docs/database/migration-tracker.md` before application. On 2026-12-21, a task-owned internal-only PostgreSQL 17.6 database (`shopcity_p5` at `[redacted private address]`) replayed all 70 migrations, including P5; `prisma migrate status` reported up to date. A 732,920-byte custom-format post-migration backup (SHA-256 `64c3851059b3c50b42f53712f8960f60b4485e57387cce58955fee011318cdb5`) restored into a second database on the same instance. Normalized source/restored schema matched, restored migration history was 70/70, and synthetic P5 integration rows were removed (final tenant/integration/control/template/message table counts were zero). The exact P5-owned container, network and volume were removed; pre-existing container identities and network/volume inventories were preserved. Detailed evidence is in `docs/release-evidence/p5-whatsapp-cloud-api-local-mock-verification-2026-12-21.md` and `[redacted local path]`. This same-instance rehearsal is not independent-cluster disaster-recovery evidence and does not authorize any shared apply.
