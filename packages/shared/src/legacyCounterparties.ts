import type {Organization} from './types';

/**
 * 从 SIM 环境（s-easytradebution.easyview.xyz）实时同步的发行商主数据（共 33 家启用发行商）
 * - 所有业务页面（询价、报价对比、订单、存续、Tap-on、机构合约）统一优先展示 shortCode（简称）
 * - 支持在「发行商管理」页随时修改名称、简称、评级、报价通道、敞口上限与支持产品
 */
export const SIM_ISSUER_ORGS: Organization[] = [
  {
    "id": "org-sim-iss-1",
    "name": "BNP Paribas / BNP Paribas Arbitrage SNC",
    "shortCode": "BNP",
    "roleType": "issuer",
    "creditRating": "A+ (S&P) / Aa3",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN",
      "PP",
      "SKYLINE",
      "FLOATER",
      "VANILLA_BOND"
    ],
    "creditLimitUsd": 80000000,
    "usedCreditUsd": 0,
    "contactEmail": "eqd-sp-apac@asia.bnpparibas.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-2",
    "name": "Credit Suisse International / HK Limited",
    "shortCode": "CS",
    "roleType": "issuer",
    "creditRating": "A+ (UBS Group)",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "ELN",
      "BEN",
      "WRA",
      "STEP_SCN",
      "AQ",
      "DQ"
    ],
    "creditLimitUsd": 40000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-desk@credit-suisse.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-3",
    "name": "Societe Generale",
    "shortCode": "Socgen",
    "roleType": "issuer",
    "creditRating": "A (S&P) / A1",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN",
      "SKYLINE"
    ],
    "creditLimitUsd": 70000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-apac@sgcib.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-4",
    "name": "Citigroup Global Markets Limited",
    "shortCode": "CITI",
    "roleType": "issuer",
    "creditRating": "A+ (S&P) / A1",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN",
      "PP",
      "SKYLINE",
      "FLOATER",
      "VANILLA_BOND"
    ],
    "creditLimitUsd": 75000000,
    "usedCreditUsd": 0,
    "contactEmail": "apac-eq-sp@citi.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-5",
    "name": "Nomura Singapore Limited",
    "shortCode": "Nomura",
    "roleType": "issuer",
    "creditRating": "BBB+ (S&P) / Baa1",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 55000000,
    "usedCreditUsd": 0,
    "contactEmail": "eq-solutions@nomura.com",
    "status": "active"
  },
  {
    "id": "org-ms",
    "name": "Morgan Stanley & Co International PLC",
    "shortCode": "MS",
    "roleType": "issuer",
    "creditRating": "A- (S&P) / A1",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 60000000,
    "usedCreditUsd": 6500000,
    "contactEmail": "ap-solutions@morganstanley.com",
    "status": "active"
  },
  {
    "id": "org-ubs",
    "name": "UBS Investment Bank",
    "shortCode": "UBS",
    "roleType": "issuer",
    "creditRating": "A+ (S&P) / Aa2",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 70000000,
    "usedCreditUsd": 11000000,
    "contactEmail": "sp-desk@ubs.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-9",
    "name": "Natixis Structured Issuance",
    "shortCode": "Natixis",
    "roleType": "issuer",
    "creditRating": "A+ (S&P) / A1",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 55000000,
    "usedCreditUsd": 0,
    "contactEmail": "eqd-apac@natixis.com",
    "status": "active"
  },
  {
    "id": "org-gs",
    "name": "Goldman Sachs",
    "shortCode": "GS",
    "roleType": "issuer",
    "creditRating": "BBB+ (S&P) / A2",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 75000000,
    "usedCreditUsd": 9800000,
    "contactEmail": "structured-notes@gs.com",
    "status": "active"
  },
  {
    "id": "org-jpm",
    "name": "J.P. Morgan",
    "shortCode": "JPM",
    "roleType": "issuer",
    "creditRating": "A+ (S&P) / Aa2",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN",
      "PP",
      "SKYLINE",
      "FLOATER",
      "VANILLA_BOND"
    ],
    "creditLimitUsd": 80000000,
    "usedCreditUsd": 14000000,
    "contactEmail": "eq-sp-apac@jpmorgan.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-12",
    "name": "Barclays Bank PLC",
    "shortCode": "Barclays",
    "roleType": "issuer",
    "creditRating": "A+ (S&P) / A1",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN",
      "PP",
      "SKYLINE",
      "FLOATER",
      "VANILLA_BOND"
    ],
    "creditLimitUsd": 65000000,
    "usedCreditUsd": 0,
    "contactEmail": "apac-sp@barclays.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-13",
    "name": "Leonteq Securities AG",
    "shortCode": "Leonteq",
    "roleType": "issuer",
    "creditRating": "BBB (Fitch)",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 50000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-hk@leonteq.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-14",
    "name": "Bank Vontobel AG",
    "shortCode": "Vontobel",
    "roleType": "issuer",
    "creditRating": "A2 (Moody's)",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 50000000,
    "usedCreditUsd": 0,
    "contactEmail": "derinet-apac@vontobel.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-17",
    "name": "Marex Financial",
    "shortCode": "Marex",
    "roleType": "issuer",
    "creditRating": "BBB (S&P)",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 45000000,
    "usedCreditUsd": 0,
    "contactEmail": "solutions-apac@marex.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-18",
    "name": "CSI Financial Products Limited (CITIC CLSA)",
    "shortCode": "Citic CLSA",
    "roleType": "issuer",
    "creditRating": "BBB+ (S&P)",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 55000000,
    "usedCreditUsd": 0,
    "contactEmail": "eqd-sp@clsa.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-19",
    "name": "China International Capital Corporation",
    "shortCode": "CICC",
    "roleType": "issuer",
    "creditRating": "BBB+ (S&P) / Baa1",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 50000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-hk@cicc.com.cn",
    "status": "active"
  },
  {
    "id": "org-sim-iss-20",
    "name": "Development Bank of Singapore (DBS)",
    "shortCode": "DBS",
    "roleType": "issuer",
    "creditRating": "AA- (S&P) / Aa1",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 70000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-desk@dbs.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-21",
    "name": "Royal Bank of Canada",
    "shortCode": "RBC",
    "roleType": "issuer",
    "creditRating": "AA- (S&P) / Aa1",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 65000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-apac@rbccm.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-23",
    "name": "Oversea-Chinese Banking Corporation Limited",
    "shortCode": "OCBC",
    "roleType": "issuer",
    "creditRating": "AA- (S&P) / Aa1",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 60000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp_autoprice@ocbc.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-24",
    "name": "HSBC Bank plc (HK)",
    "shortCode": "HSBC",
    "roleType": "issuer",
    "creditRating": "A+ (S&P) / A1",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 75000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-solutions@hsbc.com.hk",
    "status": "active"
  },
  {
    "id": "org-sim-iss-25",
    "name": "Guotai Junan Securities (HK)",
    "shortCode": "GTJA",
    "roleType": "issuer",
    "creditRating": "BBB+ (S&P) / Baa2",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 50000000,
    "usedCreditUsd": 0,
    "contactEmail": "fp-desk@gtjas.com.hk",
    "status": "active"
  },
  {
    "id": "org-sim-iss-26",
    "name": "Banco Bilbao Vizcaya Argentaria, S.A.",
    "shortCode": "BBVA",
    "roleType": "issuer",
    "creditRating": "A (S&P) / A3",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN"
    ],
    "creditLimitUsd": 55000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-apac@bbva.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-28",
    "name": "Credit Agricole Corporate and Investment Bank",
    "shortCode": "CACIB",
    "roleType": "issuer",
    "creditRating": "A+ (S&P) / Aa3",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ"
    ],
    "creditLimitUsd": 60000000,
    "usedCreditUsd": 0,
    "contactEmail": "eqd-apac@ca-cib.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-29",
    "name": "BOC International (BOCI)",
    "shortCode": "BOCI",
    "roleType": "issuer",
    "creditRating": "A (S&P) / A1",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "ELN",
      "WRA",
      "AQ",
      "DQ",
      "VAN"
    ],
    "creditLimitUsd": 50000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-desk@bocigroup.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-30",
    "name": "Leonteq_OCBC",
    "shortCode": "LTQ_OCBC",
    "roleType": "issuer",
    "creditRating": "A (S&P)",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN"
    ],
    "creditLimitUsd": 50000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-desk@ltq-ocbc.sim.example.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-31",
    "name": "Leonteq_RNL",
    "shortCode": "LTQ_RNL",
    "roleType": "issuer",
    "creditRating": "A (S&P)",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN"
    ],
    "creditLimitUsd": 50000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-desk@ltq-rnl.sim.example.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-32",
    "name": "Leonteq_SCB",
    "shortCode": "LTQ_SCB",
    "roleType": "issuer",
    "creditRating": "A (S&P)",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN"
    ],
    "creditLimitUsd": 50000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-desk@ltq-scb.sim.example.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-33",
    "name": "Raiffeisen Switzerland Cooperative",
    "shortCode": "Raiffeisen",
    "roleType": "issuer",
    "creditRating": "A+ (S&P)",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN"
    ],
    "creditLimitUsd": 45000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-desk@raiffeisen.ch",
    "status": "active"
  },
  {
    "id": "org-sim-iss-34",
    "name": "United Overseas Bank (UOB)",
    "shortCode": "UOB",
    "roleType": "issuer",
    "creditRating": "AA- (S&P) / Aa1",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN"
    ],
    "creditLimitUsd": 60000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-desk@uobgroup.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-35",
    "name": "Standard Chartered Bank",
    "shortCode": "SCB",
    "roleType": "issuer",
    "creditRating": "BBB+ (S&P) / A3",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN"
    ],
    "creditLimitUsd": 60000000,
    "usedCreditUsd": 0,
    "contactEmail": "fm-sp@sc.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-40",
    "name": "Bank of Montreal, Hong Kong Branch",
    "shortCode": "BMO",
    "roleType": "issuer",
    "creditRating": "A+ (S&P) / Aa2",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN"
    ],
    "creditLimitUsd": 55000000,
    "usedCreditUsd": 0,
    "contactEmail": "structured-products@bmo.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-42",
    "name": "Bank Julius Baer & Co. Ltd.",
    "shortCode": "JB",
    "roleType": "issuer",
    "creditRating": "A3 (Moody's)",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN",
      "STEP_FCN",
      "PHOENIX",
      "ELN",
      "BEN",
      "DCN",
      "WRA",
      "STEP_SCN",
      "SHARKFIN",
      "AQ",
      "DQ",
      "VAN",
      "PP",
      "SKYLINE",
      "FLOATER",
      "VANILLA_BOND"
    ],
    "creditLimitUsd": 50000000,
    "usedCreditUsd": 0,
    "contactEmail": "sp-desk@juliusbaer.com",
    "status": "active"
  },
  {
    "id": "org-sim-iss-43",
    "name": "Bank of America (BofA Securities)",
    "shortCode": "BOFA",
    "roleType": "issuer",
    "creditRating": "A- (S&P) / A1",
    "quoteChannel": "FIX_API",
    "supportedProducts": [
      "FCN"
    ],
    "creditLimitUsd": 75000000,
    "usedCreditUsd": 0,
    "contactEmail": "apac-eqd@bofa.com",
    "status": "active"
  }
];

/**
 * 从 SIM 环境（s-easytradebution.easyview.xyz）实时同步的托管行主数据（共 31 家，含 SIM 30 家启用项与 UBS CH）
 * - 简称遵循 SIM 原始规范：`shortName + branchShortName`（如 JB SG、UBS HK、UBS SG、CICC HK、DBS HK）
 * - 支持在「托管行管理」页随时修改 SWIFT/BIC、清算通道、辖区、支持币种与抄送邮箱
 */
export const SIM_CUSTODIAN_ORGS: Organization[] = [
  {
    "id": "cus-ubs",
    "name": "UBS Switzerland AG (Zurich Custody)",
    "shortCode": "UBS CH",
    "roleType": "custodian",
    "swiftBic": "UBSWCHZH80A",
    "clearingSystem": "Euroclear",
    "settlementEmail": "sp-settlement-ch@ubs.com",
    "jurisdiction": "Switzerland",
    "supportedCurrencies": [
      "USD",
      "EUR",
      "CHF",
      "HKD",
      "SGD",
      "GBP",
      "JPY"
    ],
    "contactEmail": "custody-ch@ubs.com",
    "status": "active"
  },
  {
    "id": "cus-jb",
    "name": "Bank Julius Baer & Co. Ltd. Singapore",
    "shortCode": "JB SG",
    "roleType": "custodian",
    "clearingSystem": "Clearstream",
    "settlementEmail": "ops-sp-sg@juliusbaer.com",
    "jurisdiction": "Singapore",
    "supportedCurrencies": [
      "USD",
      "SGD",
      "HKD",
      "CNH",
      "EUR",
      "CHF"
    ],
    "contactEmail": "settlement-sg@juliusbaer.com",
    "status": "active",
    "swiftBic": "BAERSGSGXXX"
  },
  {
    "id": "cus-sim-2",
    "name": "China International Capital Corporation Hong Kong Securities Limited",
    "shortCode": "CICC HK",
    "roleType": "custodian",
    "clearingSystem": "CMU",
    "settlementEmail": "sp-settle-hk@cicc.com.cn",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody-hk@cicc.com.cn",
    "status": "active",
    "swiftBic": "CICCHKHHXXX"
  },
  {
    "id": "cus-sim-3",
    "name": "UBS AG Hong Kong Branch",
    "shortCode": "UBS HK",
    "roleType": "custodian",
    "clearingSystem": "Euroclear",
    "settlementEmail": "sp-settlement-hk@ubs.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody-hk@ubs.com",
    "status": "active",
    "swiftBic": "UBSWCHZH80A"
  },
  {
    "id": "cus-sim-4",
    "name": "UOB Kay Hian (Hong Kong) Limited",
    "shortCode": "UOB KH HK",
    "roleType": "custodian",
    "clearingSystem": "CMU",
    "settlementEmail": "custody-hk@uobkayhian.com.hk",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody-hk@uobkayhian.com.hk",
    "status": "active",
    "swiftBic": "UOVBHKHHXXX"
  },
  {
    "id": "cus-sim-5",
    "name": "VP Bank AG Liechtenstein",
    "shortCode": "VP LI",
    "roleType": "custodian",
    "clearingSystem": "Euroclear",
    "settlementEmail": "ops-li@vpbank.com",
    "jurisdiction": "Liechtenstein",
    "supportedCurrencies": [
      "USD",
      "EUR",
      "CHF",
      "GBP"
    ],
    "contactEmail": "custody-li@vpbank.com",
    "status": "active",
    "swiftBic": "VPBVLI2XXXX"
  },
  {
    "id": "cus-sim-6",
    "name": "CMB International Securities Limited (HK)",
    "shortCode": "CMBI HK",
    "roleType": "custodian",
    "clearingSystem": "CMU",
    "settlementEmail": "custody-hk@cmbi.com.hk",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody-hk@cmbi.com.hk",
    "status": "active",
    "swiftBic": "CMBIHKHHXXX"
  },
  {
    "id": "cus-sim-7",
    "name": "Huatai Financial Holdings (Hong Kong) Limited",
    "shortCode": "Huatai HK",
    "roleType": "custodian",
    "clearingSystem": "CMU",
    "settlementEmail": "custody-hk@htsc.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody-hk@htsc.com",
    "status": "active",
    "swiftBic": "HTFHHKHHXXX"
  },
  {
    "id": "cus-sim-8",
    "name": "UBS AG Singapore Branch",
    "shortCode": "UBS SG",
    "roleType": "custodian",
    "clearingSystem": "Euroclear",
    "settlementEmail": "sp-settlement-sg@ubs.com",
    "jurisdiction": "Singapore",
    "supportedCurrencies": [
      "USD",
      "SGD",
      "HKD",
      "CNH",
      "EUR",
      "CHF"
    ],
    "contactEmail": "custody-sg@ubs.com",
    "status": "active",
    "swiftBic": "UBSWSGSGXXX"
  },
  {
    "id": "cus-sim-10",
    "name": "Goldhorse Securities Limited",
    "shortCode": "GSL HK",
    "roleType": "custodian",
    "clearingSystem": "CMU",
    "settlementEmail": "ops@goldhorse.com.hk",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody@goldhorse.com.hk",
    "status": "active"
  },
  {
    "id": "cus-sim-11",
    "name": "CSB",
    "shortCode": "CSB HK",
    "roleType": "custodian",
    "clearingSystem": "Euroclear",
    "settlementEmail": "custody@csb-hk.sim.example.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody@csb-hk.sim.example.com",
    "status": "active"
  },
  {
    "id": "cus-sim-12",
    "name": "CA Indosuez (Switzerland) SA Hong Kong",
    "shortCode": "CA Indosuez HK",
    "roleType": "custodian",
    "clearingSystem": "Euroclear",
    "settlementEmail": "ops-hk@ca-indosuez.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody-hk@ca-indosuez.com",
    "status": "active",
    "swiftBic": "AGRCHKHHXXX"
  },
  {
    "id": "cus-sim-94",
    "name": "CMBC International",
    "shortCode": "CMBC HK",
    "roleType": "custodian",
    "clearingSystem": "Euroclear",
    "settlementEmail": "custody@cmbc-hk.sim.example.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody@cmbc-hk.sim.example.com",
    "status": "active"
  },
  {
    "id": "cus-sim-95",
    "name": "CMB Wing Lung Bank Limited",
    "shortCode": "CMBWL HK",
    "roleType": "custodian",
    "clearingSystem": "CMU",
    "settlementEmail": "custody-hk@cmbwinglungbank.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody-hk@cmbwinglungbank.com",
    "status": "active",
    "swiftBic": "WUBAHKHHXXX"
  },
  {
    "id": "cus-sim-96",
    "name": "CTBC Bank Co., Ltd. (Taiwan)",
    "shortCode": "CTBC Bank TW",
    "roleType": "custodian",
    "clearingSystem": "Clearstream",
    "settlementEmail": "custody-tw@ctbcbank.com",
    "jurisdiction": "Taiwan,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "EUR",
      "JPY"
    ],
    "contactEmail": "custody-tw@ctbcbank.com",
    "status": "active",
    "swiftBic": "CTCBTWTPXXX"
  },
  {
    "id": "cus-sim-97",
    "name": "The Bank of East Asia, Limited (HK)",
    "shortCode": "BEA HK",
    "roleType": "custodian",
    "clearingSystem": "CMU",
    "settlementEmail": "custody-hk@hkbea.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody-hk@hkbea.com",
    "status": "active",
    "swiftBic": "BEASHKHHXXX"
  },
  {
    "id": "cus-sim-98",
    "name": "China Galaxy International Securities (HK) Co Ltd",
    "shortCode": "CGIS HK",
    "roleType": "custodian",
    "clearingSystem": "Euroclear",
    "settlementEmail": "custody@cgis-hk.sim.example.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody@cgis-hk.sim.example.com",
    "status": "active"
  },
  {
    "id": "cus-sim-99",
    "name": "KGI",
    "shortCode": "KGI HK",
    "roleType": "custodian",
    "clearingSystem": "Euroclear",
    "settlementEmail": "custody@kgi-hk.sim.example.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody@kgi-hk.sim.example.com",
    "status": "active"
  },
  {
    "id": "cus-sim-100",
    "name": "SinoPac Securities (Asia) Limite",
    "shortCode": "SinopacSec HK",
    "roleType": "custodian",
    "clearingSystem": "Euroclear",
    "settlementEmail": "custody@sinopacsec-hk.sim.example.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody@sinopacsec-hk.sim.example.com",
    "status": "active"
  },
  {
    "id": "cus-sim-101",
    "name": "usmart",
    "shortCode": "usmart SG",
    "roleType": "custodian",
    "clearingSystem": "Clearstream",
    "settlementEmail": "custody@usmart-sg.sim.example.com",
    "jurisdiction": "Singapore",
    "supportedCurrencies": [
      "USD",
      "SGD",
      "HKD",
      "CNH",
      "EUR",
      "CHF"
    ],
    "contactEmail": "custody@usmart-sg.sim.example.com",
    "status": "active"
  },
  {
    "id": "cus-sim-102",
    "name": "GF Securities (Hong Kong) Brokerage Limited",
    "shortCode": "GF HK",
    "roleType": "custodian",
    "clearingSystem": "Euroclear",
    "settlementEmail": "custody@gf-hk.sim.example.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody@gf-hk.sim.example.com",
    "status": "active"
  },
  {
    "id": "cus-sim-103",
    "name": "EBS",
    "shortCode": "Custodian A HK",
    "roleType": "custodian",
    "clearingSystem": "Euroclear",
    "settlementEmail": "custody@custodian-a-hk.sim.example.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody@custodian-a-hk.sim.example.com",
    "status": "active"
  },
  {
    "id": "cus-sim-104",
    "name": "DBS Bank (Hong Kong) Limited",
    "shortCode": "DBS HK",
    "roleType": "custodian",
    "clearingSystem": "CMU",
    "settlementEmail": "ops-hk@dbs.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody-hk@dbs.com",
    "status": "active",
    "swiftBic": "DHBKHKHHXXX"
  },
  {
    "id": "cus-sim-105",
    "name": "CGSI SG",
    "shortCode": "CGSI SG",
    "roleType": "custodian",
    "clearingSystem": "Clearstream",
    "settlementEmail": "custody@cgsi-sg.sim.example.com",
    "jurisdiction": "Singapore",
    "supportedCurrencies": [
      "USD",
      "SGD",
      "HKD",
      "CNH",
      "EUR",
      "CHF"
    ],
    "contactEmail": "custody@cgsi-sg.sim.example.com",
    "status": "active"
  },
  {
    "id": "cus-sim-106",
    "name": "Dah Sing Bank, Limited (HK)",
    "shortCode": "Dah Sing Bank HK",
    "roleType": "custodian",
    "clearingSystem": "CMU",
    "settlementEmail": "custody-hk@dahsing.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody-hk@dahsing.com",
    "status": "active",
    "swiftBic": "DSBAHKHHXXX"
  },
  {
    "id": "cus-sim-107",
    "name": "CA Indosuez (Switzerland) SA Singapore",
    "shortCode": "CA Indosuez SG",
    "roleType": "custodian",
    "clearingSystem": "Clearstream",
    "settlementEmail": "ops-sg@ca-indosuez.com",
    "jurisdiction": "Singapore",
    "supportedCurrencies": [
      "USD",
      "SGD",
      "HKD",
      "CNH",
      "EUR",
      "CHF"
    ],
    "contactEmail": "custody-sg@ca-indosuez.com",
    "status": "active",
    "swiftBic": "AGRCSGSGXXX"
  },
  {
    "id": "cus-sim-108",
    "name": "Shanghai Commercial Bank Limited",
    "shortCode": "Shacom HK",
    "roleType": "custodian",
    "clearingSystem": "CMU",
    "settlementEmail": "custody-hk@shacombank.com.hk",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody-hk@shacombank.com.hk",
    "status": "active",
    "swiftBic": "SCBKHKHHXXX"
  },
  {
    "id": "cus-sim-109",
    "name": "China Merchants Bank Hong Kong Branch",
    "shortCode": "CMB HK",
    "roleType": "custodian",
    "clearingSystem": "CMU",
    "settlementEmail": "custody-hk@cmbchina.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody-hk@cmbchina.com",
    "status": "active",
    "swiftBic": "CMBCHKHHXXX"
  },
  {
    "id": "cus-sim-110",
    "name": "KGI",
    "shortCode": "KGI SG",
    "roleType": "custodian",
    "clearingSystem": "Clearstream",
    "settlementEmail": "custody@kgi-sg.sim.example.com",
    "jurisdiction": "Singapore",
    "supportedCurrencies": [
      "USD",
      "SGD",
      "HKD",
      "CNH",
      "EUR",
      "CHF"
    ],
    "contactEmail": "custody@kgi-sg.sim.example.com",
    "status": "active"
  },
  {
    "id": "cus-sim-111",
    "name": "Aden",
    "shortCode": "Aden HK",
    "roleType": "custodian",
    "clearingSystem": "Euroclear",
    "settlementEmail": "custody@aden-hk.sim.example.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody@aden-hk.sim.example.com",
    "status": "active"
  },
  {
    "id": "cus-sim-112",
    "name": "BOCI Securities Limited (HK)",
    "shortCode": "BOCI HK",
    "roleType": "custodian",
    "clearingSystem": "CMU",
    "settlementEmail": "custody-hk@bocigroup.com",
    "jurisdiction": "Hong Kong SAR,China",
    "supportedCurrencies": [
      "USD",
      "HKD",
      "CNH",
      "EUR",
      "SGD"
    ],
    "contactEmail": "custody-hk@bocigroup.com",
    "status": "active",
    "swiftBic": "BKCHHKHHXXX"
  }
];

export const LEGACY_ISSUER_ORGS = SIM_ISSUER_ORGS;
export const LEGACY_CUSTODIAN_ORGS = SIM_CUSTODIAN_ORGS;

/**
 * 统一展示机构简称（发行商 / 托管行优先展示 shortCode，无则回退全称）
 */
export function orgShortLabel(
  org?: {shortCode?: string | null; name?: string | null} | null,
  fallback = '-',
): string {
  if (!org) return fallback;
  const short = org.shortCode?.trim();
  if (short) return short;
  return org.name?.trim() || fallback;
}

/**
 * 按 orgId 从机构目录实时反查最新简称（修改简称后全局即时同步）
 */
export function resolveOrgShortLabel(
  orgs: Array<{id: string; shortCode?: string | null; name?: string | null}>,
  orgId?: string | null,
  fallbackName?: string,
): string {
  if (orgId) {
    const hit = orgs.find((o) => o.id === orgId);
    if (hit) return orgShortLabel(hit, fallbackName || orgId);
  }
  return fallbackName?.trim() || orgId || '-';
}
