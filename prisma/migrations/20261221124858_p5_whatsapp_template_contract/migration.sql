ALTER TABLE "WhatsAppTemplateBinding"
  ADD COLUMN "templateId" TEXT,
  ADD COLUMN "enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "statusVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "parameterFormat" TEXT,
  ADD COLUMN "expectedParameters" JSONB,
  ADD COLUMN "approvedContentHash" TEXT;

ALTER TABLE "WhatsAppTemplateBinding"
  ADD CONSTRAINT "WhatsAppTemplateBinding_parameterFormat_check"
    CHECK ("parameterFormat" IS NULL OR "parameterFormat" = 'POSITIONAL'),
  ADD CONSTRAINT "WhatsAppTemplateBinding_expectedParameters_array_check"
    CHECK (
      "expectedParameters" IS NULL OR
      jsonb_typeof("expectedParameters") = 'array'
    ),
  ADD CONSTRAINT "WhatsAppTemplateBinding_approvedContentHash_check"
    CHECK (
      "approvedContentHash" IS NULL OR
      "approvedContentHash" ~ '^[A-Fa-f0-9]{64}$'
    );
