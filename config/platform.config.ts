export interface PlatformConfig {
  brand: {
    name: string;
    parentCompany: string;
    grievanceOfficer: {
      name: string;
      email: string;
      acknowledgmentSlaHours: number;
      resolutionSlaDays: number;
    };
  };
  modes: {
    avodFast: boolean;
    regionalSvod: boolean;
    verticalMicroDrama: boolean;
    creatorUgc: boolean;
    b2bWhitelabel: boolean;
  };
  streaming: {
    enableP2pHls: boolean;
    enableForensicWatermark: boolean;
    maxConcurrentDevices: number;
    hlsKeyTtlSeconds: number;
    freeMicroDramaEpisodesDefault: number;
    liveRtmpIngestUrl: string;
    liveHlsBaseUrl: string;
  };
  storage: {
    allowProfitAutoScale: boolean;
    profitScaleMultiplier: number; // 5x projected paid R2 cost
    freeTierSoftLimitPct: number;
    freeTierHardLimitPct: number;
    rawMasterAutoPurge: boolean;
    lazyTranscodePopularityViews: number;
    coldArchiveDays: number;
  };
  monetization: {
    currency: 'INR';
    svodPoolContentShareBps: number; // 5000 = 50%
    defaultCreatorRevShareBps: number; // 6000 = 60%
    byosBonusRevShareBps: number; // 500 = +5%
    tdsRateBps: number; // 1000 = 10%
    gstRateBps: number; // 1800 = 18%
    coinToPaiseRate: number; // 1 coin = 100 paise (₹1)
  };
}

export const platformConfig: PlatformConfig = {
  brand: {
    name: process.env.NEXT_PUBLIC_PLATFORM_NAME || 'HYPER STREAM',
    parentCompany: process.env.NEXT_PUBLIC_PARENT_COMPANY || 'HYPER TECHNOLOGIES',
    grievanceOfficer: {
      name: process.env.NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME || 'S. Sivabalaji',
      email: process.env.NEXT_PUBLIC_GRIEVANCE_OFFICER_EMAIL || 'grievance@hyperstream.in',
      acknowledgmentSlaHours: 24,
      resolutionSlaDays: 15,
    },
  },
  modes: {
    avodFast: process.env.ENABLE_AVOD_FAST !== 'false',
    regionalSvod: process.env.ENABLE_REGIONAL_SVOD !== 'false',
    verticalMicroDrama: process.env.ENABLE_MICRO_DRAMA !== 'false',
    creatorUgc: process.env.ENABLE_CREATOR_UGC !== 'false',
    b2bWhitelabel: process.env.ENABLE_B2B_WHITELABEL !== 'false',
  },
  streaming: {
    enableP2pHls: process.env.ENABLE_P2P_HLS !== 'false',
    enableForensicWatermark: process.env.ENABLE_FORENSIC_WATERMARK !== 'false',
    maxConcurrentDevices: 2,
    hlsKeyTtlSeconds: 120,
    freeMicroDramaEpisodesDefault: 3,
    liveRtmpIngestUrl: process.env.MEDIAMTX_RTMP_URL || 'rtmp://localhost:1935/live',
    liveHlsBaseUrl: process.env.MEDIAMTX_HLS_BASE_URL || 'http://localhost:8888/live',
  },
  storage: {
    allowProfitAutoScale: process.env.ALLOW_PROFIT_AUTO_SCALE === 'true',
    profitScaleMultiplier: 5,
    freeTierSoftLimitPct: 85,
    freeTierHardLimitPct: 95,
    rawMasterAutoPurge: true,
    lazyTranscodePopularityViews: 500,
    coldArchiveDays: 60,
  },
  monetization: {
    currency: 'INR',
    svodPoolContentShareBps: 5000,
    defaultCreatorRevShareBps: 6000,
    byosBonusRevShareBps: Number(process.env.BYOS_REVSHARE_BONUS_BPS || 500),
    tdsRateBps: 1000,
    gstRateBps: 1800,
    coinToPaiseRate: 100,
  },
};

export default platformConfig;
