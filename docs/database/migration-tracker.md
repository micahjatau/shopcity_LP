# Database migration and backup tracker

Last reviewed: 2026-12-24. This file is a sanitized candidate summary; it contains no connection strings, private addresses, backup locations, or credential values.

## Safety boundary

All migration and restore rehearsals for this candidate used disposable PostgreSQL only. No shared, Preview, or Production database was connected to, migrated, or modified. Do not treat this tracker as authorization to deploy a migration.

## Candidate migration inventory

| Migration                                          | Area                           | Local verification                                                                                                  | Shared-environment status |
| -------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `20261204130515_f10_sms_eligibility`               | F10 SMS eligibility gate       | Included in fresh-deploy and populated-upgrade rehearsal                                                            | Not applied               |
| `20261218191907_whatsapp_p2_persistence`           | WhatsApp persistence           | Included in candidate migration rehearsal                                                                           | Not applied               |
| `20261219104921_p3a_sms_notification_identity`     | SMS notification identity      | Included in candidate migration rehearsal                                                                           | Not applied               |
| `20261220070500_p3b_notification_submission_state` | Submission state               | Included in candidate migration rehearsal                                                                           | Not applied               |
| `20261220102500_p3c_credit_expiry_route_link`      | Credit-expiry route linkage    | Included in candidate migration rehearsal                                                                           | Not applied               |
| `20261220202000_p4a_consent_supersession`          | Consent supersession           | Included in candidate migration rehearsal                                                                           | Not applied               |
| `20261221120000_p4d_email_preference`              | Email preference               | Included in candidate migration rehearsal                                                                           | Not applied               |
| `20261221124858_p5_whatsapp_template_contract`     | WhatsApp template contract     | Included in candidate migration rehearsal                                                                           | Not applied               |
| `20261222060000_p8_governance_spend_controls`      | Governance and spend controls  | Included in candidate migration rehearsal                                                                           | Not applied               |
| `20261224150000_p8_webhook_capacity_state`         | Durable webhook capacity state | Full 75-migration deploy and transition/restart/tenant-isolation test passed on task-owned PostgreSQL Testcontainer | Not applied               |

The candidate F10 migration is additive. The existing scheduler-work-eligibility migration was preserved byte-for-byte; no applied migration was rewritten. P9 and the manually invoked webhook reconciliation interface add no database migration. The additive P8 webhook-capacity state migration was applied only inside a task-owned disposable PostgreSQL Testcontainer as the final migration in the 75-migration chain; the test confirmed its migration-ledger row and then exercised replica transition serialization, restart durability, and tenant isolation. It remains unapplied to every shared, Preview, and Production database. This was not a backup/restore rehearsal.

## Backup and restore rehearsal

A fresh deploy and populated synthetic upgrade rehearsal completed on task-owned disposable PostgreSQL. Synthetic tenant and outbox data were retained through upgrade, and F10 reported no eligible SMS work while its gates were disabled. The 47-suite integration run covered 330 passing tests with no failures; two conditional backup cases were executed separately using task-owned synthetic dumps: financial restore 3/3 and device-binding restore 1/1. No shared backup was used. The temporary synthetic pre-migration rehearsal database was dropped after fixture creation and verification; migration source files were not edited.

## Follow-up before any shared migration

Before a separately authorized Preview migration, establish a dedicated Preview database and backup/restore plan, verify the migration inventory against that database, take and validate a backup, and record the applied migration only after the authorized operation. Production remains NO-GO.
