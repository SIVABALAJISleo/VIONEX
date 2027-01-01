'use client';

import { useState } from 'react';

export default function MicroDramaPage() {
  const [episode, setEpisode] = useState(1);
  const [coins, setCoins] = useState(20);
  const isLocked = episode > 3;

  return (
    <div className="mx-auto flex max-w-md flex-col items-center space-y-4">
      <div className="relative aspect-[9/16] w-full overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 flex flex-col justify-between p-5">
        <div className="flex items-center justify-between text-xs">
          <span className="rounded bg-black/70 px-2.5 py-1 font-semibold">9:16 VERTICAL • EP {episode}</span>
          <span className="rounded bg-amber-500/20 px-2.5 py-1 font-semibold text-amber-300">{coins} Coins</span>
        </div>

        {isLocked ? (
          <div className="my-auto rounded-xl border border-zinc-700 bg-black/85 p-5 text-center space-y-3">
            <h2 className="text-lg font-bold text-white">Episode {episode} Locked</h2>
            <p className="text-xs text-zinc-400">Unlock this cliffhanger instantly with 5 coins or watch a rewarded ad.</p>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => {
                  if (coins >= 5) {
                    setCoins(coins - 5);
                    setEpisode(episode);
                  }
                }}
                className="rounded-lg bg-red-600 py-2 text-sm font-semibold text-white hover:bg-red-500"
              >
                Unlock with 5 Coins
              </button>
              <button
                onClick={() => setCoins(coins + 5)}
                className="rounded-lg border border-zinc-700 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-800"
              >
                Watch Rewarded Ad (+5 Coins)
              </button>
            </div>
          </div>
        ) : (
          <div className="my-auto text-center text-zinc-400 text-sm">
            Playing Midnight Chai: Mumbai Hustle — Episode {episode} (Free Preview)
          </div>
        )}

        <div className="flex items-center justify-between">
          <button
            onClick={() => setEpisode(Math.max(1, episode - 1))}
            className="rounded-lg bg-zinc-800 px-4 py-2 text-xs font-semibold"
          >
            ← Prev Ep
          </button>
          <button
            onClick={() => setEpisode(episode + 1)}
            className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold"
          >
            Swipe Next Ep →
          </button>
        </div>
      </div>
    </div>
  );
}
