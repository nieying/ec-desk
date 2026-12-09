BEGIN;
CREATE TABLE "WorkspaceRevision" (
  "key" TEXT PRIMARY KEY,
  "revision" BIGINT NOT NULL DEFAULT 1
);
CREATE TABLE "WorkspaceTicket" (
  "hash" TEXT PRIMARY KEY,
  "sessionId" TEXT NOT NULL REFERENCES "RefreshSession"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "WorkspaceTicket_expiresAt_idx" ON "WorkspaceTicket"("expiresAt");
COMMIT;
