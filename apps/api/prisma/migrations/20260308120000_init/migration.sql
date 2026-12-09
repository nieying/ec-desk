-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortCode" TEXT,
    "roleType" TEXT NOT NULL,
    "buyerType" TEXT,
    "dailyRfqLimit" INTEGER,
    "orderApprovalEnabled" BOOLEAN NOT NULL DEFAULT true,
    "approvalThresholdUsd" DOUBLE PRECISION,
    "buyerBusinessModules" JSONB,
    "creditLimitUsd" DOUBLE PRECISION,
    "usedCreditUsd" DOUBLE PRECISION,
    "creditRating" TEXT,
    "quoteChannel" TEXT,
    "supportedProducts" JSONB,
    "swiftBic" TEXT,
    "clearingSystem" TEXT,
    "settlementEmail" TEXT,
    "jurisdiction" TEXT,
    "supportedCurrencies" JSONB,
    "allowedProducts" JSONB,
    "allowedIssuers" JSONB,
    "contactEmail" TEXT NOT NULL,
    "status" TEXT NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgContract" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "orgName" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "issuerOrgId" TEXT,
    "issuerOrgIds" JSONB NOT NULL,
    "productCodes" JSONB NOT NULL,
    "custodianOrgIds" JSONB NOT NULL,
    "defaultUfBps" INTEGER NOT NULL DEFAULT 0,
    "allowQuote" BOOLEAN NOT NULL DEFAULT true,
    "allowOrder" BOOLEAN NOT NULL DEFAULT true,
    "channelAccount" TEXT,
    "lastLookEnabled" BOOLEAN NOT NULL DEFAULT true,
    "effectiveDate" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "updatedBy" TEXT,
    "updatedAt" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,

    CONSTRAINT "OrgContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EndClient" (
    "id" TEXT NOT NULL,
    "buyerOrgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "clientType" TEXT NOT NULL,
    "riskLevel" TEXT NOT NULL,
    "isPI" BOOLEAN NOT NULL,
    "custodianOrgId" TEXT NOT NULL,
    "custodianAccount" TEXT NOT NULL,
    "advisorUserId" TEXT,
    "advisorName" TEXT NOT NULL,
    "ibOrgId" TEXT,
    "ibRebateBps" INTEGER,

    CONSTRAINT "EndClient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "code" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "permissions" JSONB NOT NULL,
    "canViewInternalPrice" BOOLEAN NOT NULL DEFAULT false,
    "defaultDataScope" TEXT NOT NULL DEFAULT 'org',
    "isSystem" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "roleCode" TEXT NOT NULL,
    "dataScope" TEXT NOT NULL DEFAULT 'org',
    "coveredOrgIds" JSONB,
    "linkedEndClientId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
    "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
    "totpSecret" TEXT,
    "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "lastLoginAt" TEXT,
    "createdAt" TEXT NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userAgent" TEXT,
    "ip" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TEXT NOT NULL,

    CONSTRAINT "RefreshSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParamAtom" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "backendKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "group" TEXT NOT NULL,
    "valueType" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "suffix" TEXT NOT NULL,
    "pattern" TEXT NOT NULL,
    "defaultValue" TEXT NOT NULL,
    "custom" BOOLEAN NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ParamAtom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductDef" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "paramIds" JSONB NOT NULL,
    "quote" JSONB NOT NULL,
    "custom" BOOLEAN NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ProductDef_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RfqRequest" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "buyerOrgId" TEXT NOT NULL,
    "buyerOrgName" TEXT NOT NULL,
    "advisorName" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "endClientId" TEXT NOT NULL,
    "endClientName" TEXT NOT NULL,
    "discloseEndClient" BOOLEAN NOT NULL,
    "productId" TEXT NOT NULL,
    "productCode" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "solveKey" TEXT NOT NULL,
    "solveTitle" TEXT NOT NULL,
    "solveSuffix" TEXT NOT NULL,
    "contractIds" JSONB,
    "contractId" TEXT,
    "contractName" TEXT,
    "contractMode" TEXT,
    "notional" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL,
    "underlying" TEXT,
    "termsSchemaVersion" INTEGER NOT NULL DEFAULT 1,
    "terms" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "claimedByDesk" TEXT,
    "releasedQuoteId" TEXT,
    "createdAt" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,

    CONSTRAINT "RfqRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssuerQuote" (
    "id" TEXT NOT NULL,
    "rfqId" TEXT NOT NULL,
    "issuerOrgId" TEXT NOT NULL,
    "issuerName" TEXT NOT NULL,
    "contractId" TEXT,
    "contractName" TEXT,
    "contractMode" TEXT,
    "contractUfBps" INTEGER,
    "status" TEXT NOT NULL,
    "nakedValue" DOUBLE PRECISION,
    "uf" DOUBLE PRECISION,
    "grossMargin" DOUBLE PRECISION,
    "clientPrice" DOUBLE PRECISION,
    "rejectReason" TEXT,
    "validUntil" TEXT,
    "updatedAt" TEXT NOT NULL,

    CONSTRAINT "IssuerQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyQuote" (
    "id" TEXT NOT NULL,
    "productCode" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "underlying" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "tenor" TEXT NOT NULL,
    "solveKey" TEXT NOT NULL,
    "solveTitle" TEXT NOT NULL,
    "terms" JSONB NOT NULL,
    "issuerOrgId" TEXT NOT NULL,
    "issuerName" TEXT NOT NULL,
    "nakedValue" DOUBLE PRECISION NOT NULL,
    "uf" DOUBLE PRECISION NOT NULL,
    "clientPrice" DOUBLE PRECISION NOT NULL,
    "published" BOOLEAN NOT NULL,
    "validDate" TEXT NOT NULL,

    CONSTRAINT "DailyQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplaceListing" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "initiatorName" TEXT NOT NULL,
    "productCode" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "underlying" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "issuerOrgId" TEXT NOT NULL,
    "issuerName" TEXT NOT NULL,
    "clientNotePrice" DOUBLE PRECISION NOT NULL,
    "denomination" DOUBLE PRECISION NOT NULL,
    "minSize" DOUBLE PRECISION NOT NULL,
    "maxSize" DOUBLE PRECISION NOT NULL,
    "deadline" TEXT NOT NULL,
    "terms" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "delistReason" TEXT,
    "delistNote" TEXT,
    "createdAt" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,

    CONSTRAINT "MarketplaceListing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JoinOrder" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "buyerOrgId" TEXT NOT NULL,
    "buyerOrgName" TEXT NOT NULL,
    "endClientId" TEXT,
    "endClientName" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "units" INTEGER NOT NULL,
    "lockedNotePrice" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL,
    "rejectReasonType" TEXT,
    "rejectNote" TEXT,
    "orderId" TEXT,
    "createdAt" TEXT NOT NULL,

    CONSTRAINT "JoinOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TradeOrder" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "direction" TEXT NOT NULL DEFAULT 'buy',
    "placedByMode" TEXT NOT NULL DEFAULT 'agency',
    "rfqId" TEXT,
    "listingId" TEXT,
    "parentOrderId" TEXT,
    "unwindPositionId" TEXT,
    "buyerOrgId" TEXT NOT NULL,
    "buyerOrgName" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "endClientId" TEXT NOT NULL,
    "endClientName" TEXT NOT NULL,
    "contractId" TEXT,
    "contractName" TEXT,
    "contractMode" TEXT,
    "custodianOrgId" TEXT NOT NULL,
    "custodianName" TEXT NOT NULL,
    "custodianStatus" TEXT NOT NULL DEFAULT 'not_sent',
    "custodianSentAt" TEXT,
    "custodianConfirmedAt" TEXT,
    "suitabilityStatus" TEXT NOT NULL DEFAULT 'passed',
    "suitabilityNote" TEXT,
    "issuerOrgId" TEXT NOT NULL,
    "issuerName" TEXT NOT NULL,
    "productCode" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "notional" DOUBLE PRECISION NOT NULL,
    "orderType" TEXT,
    "limitUnderlying" TEXT,
    "limitPrice" DOUBLE PRECISION,
    "limitCurrency" TEXT,
    "settlementType" TEXT,
    "quantityMode" TEXT,
    "sharesPerDay" INTEGER,
    "totalShares" INTEGER,
    "indicativeNotional" DOUBLE PRECISION,
    "maxNotional" DOUBLE PRECISION,
    "denomination" DOUBLE PRECISION,
    "solveKey" TEXT NOT NULL,
    "clientPrice" DOUBLE PRECISION NOT NULL,
    "previousClientPrice" DOUBLE PRECISION,
    "nakedPrice" DOUBLE PRECISION NOT NULL,
    "uf" DOUBLE PRECISION NOT NULL,
    "grossMargin" DOUBLE PRECISION NOT NULL,
    "ibOrgId" TEXT,
    "ibRebateBps" INTEGER NOT NULL,
    "underlying" TEXT,
    "termsSchemaVersion" INTEGER NOT NULL DEFAULT 1,
    "terms" JSONB NOT NULL,
    "isin" TEXT,
    "valoren" TEXT,
    "fixingPrices" JSONB,
    "tradeDate" TEXT,
    "issueDate" TEXT,
    "finalValuationDate" TEXT,
    "maturityDate" TEXT,
    "officialSchedule" JSONB,
    "documents" JSONB,
    "modifications" JSONB,
    "bestExecutionSnapshot" JSONB,
    "isSplitParent" BOOLEAN NOT NULL DEFAULT false,
    "approvalRequired" BOOLEAN NOT NULL,
    "riskBlockedReason" TEXT,
    "status" TEXT NOT NULL,
    "createdAt" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,

    CONSTRAINT "TradeOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LifecyclePosition" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "isin" TEXT NOT NULL,
    "valoren" TEXT,
    "productCode" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "underlying" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "notional" DOUBLE PRECISION NOT NULL,
    "initialPrice" DOUBLE PRECISION NOT NULL,
    "strikePct" DOUBLE PRECISION NOT NULL,
    "koPct" DOUBLE PRECISION,
    "koStepdownPct" DOUBLE PRECISION,
    "kiType" TEXT NOT NULL,
    "kiPct" DOUBLE PRECISION,
    "couponBarrierPct" DOUBLE PRECISION,
    "couponType" TEXT,
    "couponRatePa" DOUBLE PRECISION,
    "leveragePct" DOUBLE PRECISION,
    "guaranteedPeriods" INTEGER NOT NULL,
    "totalPeriods" INTEGER NOT NULL,
    "currentPeriod" INTEGER NOT NULL,
    "kiTriggered" BOOLEAN NOT NULL,
    "missedPeriods" INTEGER NOT NULL,
    "accruedCouponAmount" DOUBLE PRECISION NOT NULL,
    "paidCouponAmount" DOUBLE PRECISION NOT NULL,
    "accumulatedShares" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "buyerOrgId" TEXT NOT NULL,
    "buyerOrgName" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "endClientId" TEXT NOT NULL,
    "endClientName" TEXT NOT NULL,
    "custodianName" TEXT NOT NULL,
    "calcAgentOrgId" TEXT NOT NULL,
    "calcAgentName" TEXT NOT NULL,
    "nextObservationDate" TEXT NOT NULL,
    "terms" JSONB NOT NULL,
    "seq" SERIAL NOT NULL,

    CONSTRAINT "LifecyclePosition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LifecycleEvent" (
    "id" TEXT NOT NULL,
    "positionId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "observedPrice" DOUBLE PRECISION NOT NULL,
    "summary" TEXT NOT NULL,
    "cashAmount" DOUBLE PRECISION NOT NULL,
    "sharesCount" INTEGER,
    "verifiedByCalcAgent" BOOLEAN NOT NULL,

    CONSTRAINT "LifecycleEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorEmail" TEXT,
    "actorRole" TEXT,
    "actorSide" TEXT NOT NULL,
    "actorOrgId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "ip" TEXT,
    "createdAt" TEXT NOT NULL,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExportTemplate" (
    "id" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'personal',
    "orgId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "ownerName" TEXT,
    "columns" JSONB NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TEXT NOT NULL,
    "updatedAt" TEXT NOT NULL,

    CONSTRAINT "ExportTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Organization_roleType_status_idx" ON "Organization"("roleType", "status");

-- CreateIndex
CREATE INDEX "Organization_shortCode_idx" ON "Organization"("shortCode");

-- CreateIndex
CREATE UNIQUE INDEX "OrgContract_code_key" ON "OrgContract"("code");

-- CreateIndex
CREATE INDEX "OrgContract_orgId_status_seq_idx" ON "OrgContract"("orgId", "status", "seq");

-- CreateIndex
CREATE INDEX "OrgContract_mode_status_idx" ON "OrgContract"("mode", "status");

-- CreateIndex
CREATE INDEX "EndClient_buyerOrgId_idx" ON "EndClient"("buyerOrgId");

-- CreateIndex
CREATE INDEX "EndClient_advisorUserId_idx" ON "EndClient"("advisorUserId");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_orgId_side_status_idx" ON "User"("orgId", "side", "status");

-- CreateIndex
CREATE INDEX "User_roleCode_idx" ON "User"("roleCode");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshSession_tokenHash_key" ON "RefreshSession"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "ParamAtom_key_key" ON "ParamAtom"("key");

-- CreateIndex
CREATE UNIQUE INDEX "ProductDef_code_key" ON "ProductDef"("code");

-- CreateIndex
CREATE UNIQUE INDEX "RfqRequest_code_key" ON "RfqRequest"("code");

-- CreateIndex
CREATE INDEX "RfqRequest_buyerOrgId_status_seq_idx" ON "RfqRequest"("buyerOrgId", "status", "seq");

-- CreateIndex
CREATE INDEX "RfqRequest_productCode_seq_idx" ON "RfqRequest"("productCode", "seq");

-- CreateIndex
CREATE INDEX "RfqRequest_createdAt_idx" ON "RfqRequest"("createdAt");

-- CreateIndex
CREATE INDEX "RfqRequest_underlying_idx" ON "RfqRequest"("underlying");

-- CreateIndex
CREATE INDEX "IssuerQuote_rfqId_status_idx" ON "IssuerQuote"("rfqId", "status");

-- CreateIndex
CREATE INDEX "IssuerQuote_issuerOrgId_status_idx" ON "IssuerQuote"("issuerOrgId", "status");

-- CreateIndex
CREATE INDEX "DailyQuote_published_validDate_idx" ON "DailyQuote"("published", "validDate");

-- CreateIndex
CREATE INDEX "DailyQuote_issuerOrgId_idx" ON "DailyQuote"("issuerOrgId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketplaceListing_code_key" ON "MarketplaceListing"("code");

-- CreateIndex
CREATE INDEX "MarketplaceListing_status_seq_idx" ON "MarketplaceListing"("status", "seq");

-- CreateIndex
CREATE INDEX "MarketplaceListing_issuerOrgId_status_idx" ON "MarketplaceListing"("issuerOrgId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TradeOrder_code_key" ON "TradeOrder"("code");

-- CreateIndex
CREATE INDEX "TradeOrder_buyerOrgId_status_seq_idx" ON "TradeOrder"("buyerOrgId", "status", "seq");

-- CreateIndex
CREATE INDEX "TradeOrder_issuerOrgId_status_seq_idx" ON "TradeOrder"("issuerOrgId", "status", "seq");

-- CreateIndex
CREATE INDEX "TradeOrder_createdAt_idx" ON "TradeOrder"("createdAt");

-- CreateIndex
CREATE INDEX "TradeOrder_endClientId_status_idx" ON "TradeOrder"("endClientId", "status");

-- CreateIndex
CREATE INDEX "TradeOrder_parentOrderId_idx" ON "TradeOrder"("parentOrderId");

-- CreateIndex
CREATE INDEX "TradeOrder_rfqId_idx" ON "TradeOrder"("rfqId");

-- CreateIndex
CREATE INDEX "TradeOrder_underlying_idx" ON "TradeOrder"("underlying");

-- CreateIndex
CREATE UNIQUE INDEX "LifecyclePosition_code_key" ON "LifecyclePosition"("code");

-- CreateIndex
CREATE INDEX "LifecyclePosition_buyerOrgId_status_seq_idx" ON "LifecyclePosition"("buyerOrgId", "status", "seq");

-- CreateIndex
CREATE INDEX "LifecyclePosition_calcAgentOrgId_status_seq_idx" ON "LifecyclePosition"("calcAgentOrgId", "status", "seq");

-- CreateIndex
CREATE INDEX "LifecyclePosition_endClientId_status_idx" ON "LifecyclePosition"("endClientId", "status");

-- CreateIndex
CREATE INDEX "LifecyclePosition_orderId_idx" ON "LifecyclePosition"("orderId");

-- CreateIndex
CREATE INDEX "LifecyclePosition_kiTriggered_status_idx" ON "LifecyclePosition"("kiTriggered", "status");

-- CreateIndex
CREATE INDEX "LifecycleEvent_positionId_date_idx" ON "LifecycleEvent"("positionId", "date");

-- CreateIndex
CREATE INDEX "LifecycleEvent_type_idx" ON "LifecycleEvent"("type");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorOrgId_action_idx" ON "AuditLog"("actorOrgId", "action");

-- CreateIndex
CREATE INDEX "AuditLog_targetType_targetId_idx" ON "AuditLog"("targetType", "targetId");

-- CreateIndex
CREATE INDEX "AuditLog_actorSide_createdAt_idx" ON "AuditLog"("actorSide", "createdAt");

-- CreateIndex
CREATE INDEX "ExportTemplate_orgId_module_idx" ON "ExportTemplate"("orgId", "module");

-- CreateIndex
CREATE INDEX "ExportTemplate_ownerUserId_module_idx" ON "ExportTemplate"("ownerUserId", "module");

-- AddForeignKey
ALTER TABLE "OrgContract" ADD CONSTRAINT "OrgContract_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EndClient" ADD CONSTRAINT "EndClient_buyerOrgId_fkey" FOREIGN KEY ("buyerOrgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_roleCode_fkey" FOREIGN KEY ("roleCode") REFERENCES "Role"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefreshSession" ADD CONSTRAINT "RefreshSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssuerQuote" ADD CONSTRAINT "IssuerQuote_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "RfqRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JoinOrder" ADD CONSTRAINT "JoinOrder_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "MarketplaceListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LifecycleEvent" ADD CONSTRAINT "LifecycleEvent_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "LifecyclePosition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

