-- C2：回填询价/订单的 underlying 与 termsSchemaVersion（在 prisma db push 新列之后执行）
BEGIN;

UPDATE "RfqRequest"
SET
  "underlying" = NULLIF(TRIM(BOTH '"' FROM (terms::jsonb ->> 'underlying')), ''),
  "termsSchemaVersion" = COALESCE("termsSchemaVersion", 1)
WHERE "underlying" IS NULL OR "termsSchemaVersion" IS NULL;

UPDATE "TradeOrder"
SET
  "underlying" = NULLIF(TRIM(BOTH '"' FROM (terms::jsonb ->> 'underlying')), ''),
  "termsSchemaVersion" = COALESCE("termsSchemaVersion", 1)
WHERE "underlying" IS NULL OR "termsSchemaVersion" IS NULL;

-- 给历史条款 JSON 盖戳（可选）
UPDATE "RfqRequest"
SET terms = jsonb_set(COALESCE(terms::jsonb, '{}'::jsonb), '{_schemaVersion}', '"1"', true)
WHERE (terms::jsonb ->> '_schemaVersion') IS NULL;

UPDATE "TradeOrder"
SET terms = jsonb_set(COALESCE(terms::jsonb, '{}'::jsonb), '{_schemaVersion}', '"1"', true)
WHERE (terms::jsonb ->> '_schemaVersion') IS NULL;

COMMIT;
