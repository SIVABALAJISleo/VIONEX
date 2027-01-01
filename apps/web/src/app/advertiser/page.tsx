'use client';

import { useState } from 'react';

export default function AdvertiserPortalPage() {
  const [name, setName] = useState('');
  const [slot, setSlot] = useState<'PRE_ROLL' | 'MID_ROLL' | 'REWARDED'>('PRE_ROLL');
  const [cpmInr, setCpmInr] = useState('120');
  const [budgetInr, setBudgetInr] = useState('5000');
  const [statusMsg, setStatusMsg] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setStatusMsg('Please enter a campaign name.');
      return;
    }
    setStatusMsg(
      `Campaign "${name}" configured (${slot}, ₹${cpmInr} CPM, ₹${budgetInr} cap). Submit via authenticated POST /api/v1/ads/campaigns.`
    );
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-[#0F0F0F]">Self-Serve Sponsor Ad Manager (VAST 4.1)</h1>
          <p className="text-sm text-[#606060]">
            Launch direct regional campaigns on HYPER STREAM with geo/language targeting and strict CPM budget caps.
          </p>
        </div>
        <span className="rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700">
          Direct Sponsor Engine Active
        </span>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-[#E5E5E5] bg-white p-6 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-[#606060] mb-1">Campaign Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Diwali Regional Launch"
              className="w-full rounded-lg border border-[#E5E5E5] px-3 py-2 text-sm text-[#0F0F0F]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#606060] mb-1">Ad Slot</label>
            <select
              value={slot}
              onChange={(e) => setSlot(e.target.value as 'PRE_ROLL' | 'MID_ROLL' | 'REWARDED')}
              className="w-full rounded-lg border border-[#E5E5E5] px-3 py-2 text-sm text-[#0F0F0F]"
            >
              <option value="PRE_ROLL">Pre-Roll (15s Skippable/Linear)</option>
              <option value="MID_ROLL">Mid-Roll (Chapter Break)</option>
              <option value="REWARDED">Rewarded Ad (Unlocks Micro-Drama Coins)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#606060] mb-1">Bid CPM (INR)</label>
            <input
              type="number"
              min="1"
              value={cpmInr}
              onChange={(e) => setCpmInr(e.target.value)}
              className="w-full rounded-lg border border-[#E5E5E5] px-3 py-2 text-sm text-[#0F0F0F]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#606060] mb-1">Total Budget Cap (INR)</label>
            <input
              type="number"
              min="100"
              value={budgetInr}
              onChange={(e) => setBudgetInr(e.target.value)}
              className="w-full rounded-lg border border-[#E5E5E5] px-3 py-2 text-sm text-[#0F0F0F]"
            />
          </div>
        </div>
        <button type="submit" className="rounded-lg bg-[#FF0000] px-5 py-2 text-sm font-semibold text-white hover:bg-[#CC0000]">
          Preview &amp; Queue VAST 4.1 Campaign
        </button>
        {statusMsg && <p className="text-xs font-medium text-emerald-700">{statusMsg}</p>}
      </form>
    </div>
  );
}
