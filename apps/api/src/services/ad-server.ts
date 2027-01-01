export interface AdCampaignCandidate {
  id: string;
  name: string;
  adSlot: 'PRE_ROLL' | 'MID_ROLL' | 'REWARDED';
  creativeVideoUrl: string;
  clickThroughUrl: string;
  targetLanguages: string[];
  targetGeos: string[];
  cpmPaise: number;
  budgetPaise: number;
  spentPaise: number;
  impressionsCap: number;
  impressionsServed: number;
  status: string;
}

export function selectDirectSponsorCampaign(
  campaigns: AdCampaignCandidate[],
  slot: 'PRE_ROLL' | 'MID_ROLL' | 'REWARDED',
  language: string,
  geo: string
): AdCampaignCandidate | null {
  const eligible = campaigns.filter(
    (c) =>
      c.status === 'ACTIVE' &&
      c.adSlot === slot &&
      c.impressionsServed < c.impressionsCap &&
      c.spentPaise + Math.ceil(c.cpmPaise / 1000) <= c.budgetPaise &&
      (c.targetLanguages.length === 0 || c.targetLanguages.includes(language)) &&
      (c.targetGeos.length === 0 || c.targetGeos.includes(geo))
  );
  if (eligible.length === 0) return null;
  return eligible.sort((a, b) => b.cpmPaise - a.cpmPaise)[0];
}

function xmlEscape(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildVast41Xml(campaign: AdCampaignCandidate | null, trackingBaseUrl: string): string {
  if (!campaign) {
    return `<?xml version="1.0" encoding="UTF-8"?>\n<VAST version="4.1"></VAST>`;
  }
  const safeId = xmlEscape(campaign.id);
  const safeTitle = xmlEscape(campaign.name);
  const safeMedia = xmlEscape(campaign.creativeVideoUrl);
  const safeClick = xmlEscape(campaign.clickThroughUrl);
  const safeImpression = xmlEscape(`${trackingBaseUrl}/api/v1/ads/campaigns/${campaign.id}/impression`);
  const safeClickTrack = xmlEscape(`${trackingBaseUrl}/api/v1/ads/campaigns/${campaign.id}/click`);

  return `<?xml version="1.0" encoding="UTF-8"?>
<VAST version="4.1">
  <Ad id="${safeId}">
    <InLine>
      <AdSystem>HYPER STREAM Direct Sponsor AdServer</AdSystem>
      <AdTitle>${safeTitle}</AdTitle>
      <Impression><![CDATA[${safeImpression}]]></Impression>
      <Creatives>
        <Creative>
          <Linear>
            <Duration>00:00:15</Duration>
            <VideoClicks>
              <ClickThrough><![CDATA[${safeClick}]]></ClickThrough>
              <ClickTracking><![CDATA[${safeClickTrack}]]></ClickTracking>
            </VideoClicks>
            <MediaFiles>
              <MediaFile delivery="progressive" type="video/mp4" width="1280" height="720">
                <![CDATA[${safeMedia}]]>
              </MediaFile>
            </MediaFiles>
          </Linear>
        </Creative>
      </Creatives>
    </InLine>
  </Ad>
</VAST>`;
}
