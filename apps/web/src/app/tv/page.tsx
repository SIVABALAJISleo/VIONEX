'use client';

import { useState } from 'react';

export default function TvPairingPage() {
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');

  const approveDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim().length !== 6) {
      setMessage('Enter the 6-character code shown on your Smart TV.');
      return;
    }
    setMessage(`Pairing code ${code.toUpperCase()} ready to submit to POST /api/v1/tv/pair/approve.`);
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-12 space-y-6">
      <h1 className="text-2xl font-bold text-[#0F0F0F]">Link Smart TV / Set-Top Box</h1>
      <p className="text-sm text-[#606060]">
        Supports Android TV, Fire TV, Samsung Tizen, LG webOS, and JioSTB via D-pad remote login.
      </p>
      <form onSubmit={approveDevice} className="rounded-xl border border-[#E5E5E5] bg-white p-6 space-y-4">
        <label className="block text-xs font-semibold text-[#606060]">6-Character TV Code</label>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 6))}
          placeholder="AB12CD"
          className="w-full rounded-lg border border-[#E5E5E5] px-4 py-3 text-center text-2xl font-mono tracking-widest uppercase text-[#0F0F0F]"
        />
        <button type="submit" className="w-full rounded-lg bg-[#FF0000] py-2.5 text-sm font-semibold text-white hover:bg-[#CC0000]">
          Approve TV Device
        </button>
        {message && <p className="text-xs font-medium text-emerald-700">{message}</p>}
      </form>
    </div>
  );
}
