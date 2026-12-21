import React, { useState } from 'react';
import bgToday from '../assets/images/bg_stadium_today_1797847752576.jpg';
import bgOver25 from '../assets/images/bg_stadium_over25_1797847752348.jpg';
import bgBtts from '../assets/images/btts_split_strikers_1797550396812.jpg';
import bgCards from '../assets/images/bg_stadium_cards_1797847752944.jpg';
import bgSpecial from '../assets/images/bg_stadium_special_1797847752835.jpg';
import bgMultiPicks from '../assets/images/bg_stadium_multipicks_1797847754373.jpg';
import bgResults from '../assets/images/bg_stadium_results_1797847753575.jpg';

export type PublicTabId = 'today' | 'over25' | 'btts' | 'cards' | 'special' | 'odds' | 'results';
export type BackdropMoodId = PublicTabId | 'admin';

const BACKDROP_BY_TAB: Record<BackdropMoodId, string> = {
  today: bgToday,
  over25: bgOver25,
  btts: bgBtts,
  cards: bgCards,
  special: bgSpecial,
  odds: bgMultiPicks,
  results: bgResults,
  admin: bgResults,
};

interface StadiumBackdropProps {
  activeTab: BackdropMoodId;
}

/**
 * Full-viewport fixed stadium atmosphere layer that smoothly crossfades
 * per active tab under a balanced mid-tone scrim + subtle photo-mood tint.
 */
export const StadiumBackdrop: React.FC<StadiumBackdropProps> = ({ activeTab }) => {
  const [failedTabs, setFailedTabs] = useState<Record<string, boolean>>({});

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none"
      style={{ background: 'var(--bg-canvas)' }}
    >
      {(Object.keys(BACKDROP_BY_TAB) as BackdropMoodId[]).map((tabId) => {
        const isActive = tabId === activeTab;
        if (failedTabs[tabId]) return null;
        return (
          <img
            key={tabId}
            src={BACKDROP_BY_TAB[tabId]}
            alt=""
            decoding="async"
            loading={isActive ? 'eager' : 'lazy'}
            onError={() =>
              setFailedTabs((prev) => ({
                ...prev,
                [tabId]: true,
              }))
            }
            className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-700 ease-out ${
              isActive ? 'opacity-100' : 'opacity-0'
            }`}
          />
        );
      })}

      {/* Balanced light/dark scrim so photography remains unmistakably visible */}
      <div
        className="absolute inset-0 transition-colors duration-500"
        style={{
          background: 'var(--stadium-scrim)',
        }}
      />
      {/* Subtle photo-matched mood tint harmonized with active tab */}
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{
          background: 'var(--stadium-mood-wash)',
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background: 'var(--stadium-vignette)',
        }}
      />
    </div>
  );
};
