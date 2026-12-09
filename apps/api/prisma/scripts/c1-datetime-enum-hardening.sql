-- C1 后续（可选、需维护窗口）：将展示用 String 时间戳升级为 timestamptz，并引入状态枚举。
-- 当前应用层仍以 String ISO/展示标签读写；本脚本不自动执行。
-- 执行前务必：pg_dump 备份，并在 _test 库先演练。

BEGIN;

-- 示例：审计时间列硬化（先加新列 → 回填 → 切读写 → 删旧列）
-- ALTER TABLE "AuditLog" ADD COLUMN "createdAtTs" TIMESTAMPTZ;
-- UPDATE "AuditLog" SET "createdAtTs" = NULLIF("createdAt", '')::timestamptz WHERE "createdAtTs" IS NULL;
-- CREATE INDEX IF NOT EXISTS "AuditLog_createdAtTs_idx" ON "AuditLog" ("createdAtTs");

-- 示例：订单状态枚举（需确认无脏数据）
-- CREATE TYPE "OrderStatus" AS ENUM (
--   'pending_approval','pending_last_look','repriced','confirmed','ts_confirmed',
--   'settled','cancelled','rejected_internal','declined_issuer'
-- );
-- ALTER TABLE "TradeOrder" ALTER COLUMN "status" TYPE "OrderStatus" USING ("status"::"OrderStatus");

-- 示例：询价状态枚举
-- CREATE TYPE "RfqStatus" AS ENUM (
--   'submitted','inquiring','released','ordered','expired','closed'
-- );
-- ALTER TABLE "RfqRequest" ALTER COLUMN "status" TYPE "RfqStatus" USING ("status"::"RfqStatus");

COMMIT;
