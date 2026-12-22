import React, { useEffect, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { PlayerCardIcon, ScoreAssistIcon } from './PitchIcons';
import slideTackleUrl from '../assets/images/card_slide_tackle_1797851717964.jpg';
import yellowCautionUrl from '../assets/images/card_yellow_caution_1797851716128.jpg';
import shirtPullUrl from '../assets/images/card_shirt_pull_1797851717472.jpg';
import aerialDuelUrl from '../assets/images/card_aerial_duel_1797851718684.jpg';
import midfieldCrunchUrl from '../assets/images/card_midfield_crunch_1797851719995.jpg';
import redConfrontationUrl from '../assets/images/card_red_confrontation_1797851719977.jpg';
import gaThroughBallUrl from '../assets/images/ga_through_ball_1797950735641.jpg';
import gaWingerCrossUrl from '../assets/images/ga_winger_cross_1797950736627.jpg';
import gaStrikerFinishUrl from '../assets/images/ga_striker_finish_1797950738258.jpg';
import gaCurlingStrikeUrl from '../assets/images/ga_curling_strike_1797950738485.jpg';
import gaCutbackAssistUrl from '../assets/images/ga_cutback_assist_1797950737580.jpg';
import gaGoalCelebrationUrl from '../assets/images/ga_goal_celebration_1797950738434.jpg';

interface ActionScene {
  id: string;
  src: string;
  caption: string;
  alt: string;
  fallbackGradient: string;
}

const CARD_SCENES: ActionScene[] = [
  {
    id: 'slide-tackle',
    src: slideTackleUrl,
    caption: 'Late Slide Tackle',
    alt: 'Center-back executing a hard low sliding tackle through wet turf and rain mist under stadium floodlights',
    fallbackGradient: 'linear-gradient(135deg, rgba(15,23,42,0.92), rgba(30,58,138,0.68))',
  },
  {
    id: 'yellow-caution',
    src: yellowCautionUrl,
    caption: 'Yellow Card Caution',
    alt: 'Referee raising a yellow card toward a defensive midfielder arguing under night rain and floodlights',
    fallbackGradient: 'linear-gradient(135deg, rgba(15,23,42,0.92), rgba(180,83,9,0.68))',
  },
  {
    id: 'shirt-pull',
    src: shirtPullUrl,
    caption: 'Tactical Shirt Pull',
    alt: 'Holding midfielder grabbing the back of a sprinting winger jersey during a counterattack',
    fallbackGradient: 'linear-gradient(135deg, rgba(15,23,42,0.92), rgba(51,65,85,0.72))',
  },
  {
    id: 'aerial-duel',
    src: aerialDuelUrl,
    caption: 'Aerial Duel Clash',
    alt: 'Defender and striker colliding mid-air shoulder-to-shoulder competing for a high ball under lights',
    fallbackGradient: 'linear-gradient(135deg, rgba(15,23,42,0.92), rgba(29,78,216,0.68))',
  },
  {
    id: 'midfield-crunch',
    src: midfieldCrunchUrl,
    caption: 'Midfield Crunch',
    alt: 'Two midfielders colliding boot-to-boot in a fierce late challenge kicking up grass blades and water',
    fallbackGradient: 'linear-gradient(135deg, rgba(15,23,42,0.92), rgba(136,19,55,0.68))',
  },
  {
    id: 'red-confrontation',
    src: redConfrontationUrl,
    caption: 'Straight Red Moment',
    alt: 'Referee holding up a straight red card while rival players confront each other beneath stadium lights',
    fallbackGradient: 'linear-gradient(135deg, rgba(15,23,42,0.92), rgba(190,18,60,0.7))',
  },
];

const ATTACKER_SCENES: ActionScene[] = [
  {
    id: 'through-ball',
    src: gaThroughBallUrl,
    caption: 'Through-Ball Assist',
    alt: 'Attacking midfielder threading a razor-sharp low through-ball between defenders to split the backline under stadium lights',
    fallbackGradient: 'linear-gradient(135deg, rgba(15,23,42,0.92), rgba(29,78,216,0.72))',
  },
  {
    id: 'winger-cross',
    src: gaWingerCrossUrl,
    caption: 'Whipping Cross',
    alt: 'Pacey winger bending a driven cross from the touchline toward a striker making a near-post run',
    fallbackGradient: 'linear-gradient(135deg, rgba(15,23,42,0.92), rgba(14,116,144,0.72))',
  },
  {
    id: 'striker-finish',
    src: gaStrikerFinishUrl,
    caption: 'Clinical Finish',
    alt: 'Striker striking a composed first-time volley cleanly into the far corner past a diving goalkeeper',
    fallbackGradient: 'linear-gradient(135deg, rgba(15,23,42,0.92), rgba(180,83,9,0.68))',
  },
  {
    id: 'curling-strike',
    src: gaCurlingStrikeUrl,
    caption: 'Curling Strike',
    alt: 'Wide forward cutting inside and bending a dipping right-footed shot toward the top corner under floodlights',
    fallbackGradient: 'linear-gradient(135deg, rgba(15,23,42,0.92), rgba(109,40,217,0.68))',
  },
  {
    id: 'cutback-assist',
    src: gaCutbackAssistUrl,
    caption: 'Cutback Assist',
    alt: 'Forward driving to the byline and pulling a sharp low cutback across the six-yard box for a teammate',
    fallbackGradient: 'linear-gradient(135deg, rgba(15,23,42,0.92), rgba(30,58,138,0.7))',
  },
  {
    id: 'goal-celebration',
    src: gaGoalCelebrationUrl,
    caption: 'Goal Celebration',
    alt: 'Scorer and provider embracing near the corner flag as the stadium crowd erupts beneath bright night lights',
    fallbackGradient: 'linear-gradient(135deg, rgba(15,23,42,0.92), rgba(190,18,60,0.68))',
  },
];

export interface CardsActionReelProps {
  variant?: 'cards' | 'attackers';
}

export const CardsActionReel: React.FC<CardsActionReelProps> = ({ variant = 'cards' }) => {
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const [isPlaying, setIsPlaying] = useState(true);

  const scenes = variant === 'attackers' ? ATTACKER_SCENES : CARD_SCENES;
  // Clone slide 1 at position 7 so the 6s CSS keyframe loop wraps invisibly back to 0%
  const loopSlides: ActionScene[] = [...scenes, scenes[0]];

  useEffect(() => {
    setIsPlaying(true);
  }, [variant]);

  const markFailed = (id: string) => {
    setFailedIds((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
  };

  const reelLabel =
    variant === 'attackers'
      ? 'Looping football assists, through-balls, finishes, and goal celebrations reel'
      : 'Looping football tackles, tactical fouls, and booking reel';

  return (
    <div className="relative w-full overflow-hidden rounded-b-3xl" aria-label={reelLabel}>
      <div
        key={variant}
        className="cards-video-track flex"
        data-paused={isPlaying ? 'false' : 'true'}
      >
        {loopSlides.map((scene, idx) => {
          const isClone = idx === scenes.length;
          const displayIdx = idx % scenes.length;
          const failed = Boolean(failedIds[scene.id]);
          return (
            <figure
              key={`${variant}-${scene.id}-${idx}`}
              aria-hidden={isClone || undefined}
              className="cards-video-slide relative shrink-0 aspect-[16/9] sm:aspect-[16/7] max-h-[400px] overflow-hidden select-none"
            >
              {!failed ? (
                <img
                  src={scene.src}
                  alt={isClone ? '' : scene.alt}
                  loading="eager"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => markFailed(scene.id)}
                  className="w-full h-full object-cover object-center"
                />
              ) : (
                <div
                  className="w-full h-full flex flex-col items-center justify-center gap-2 p-6 text-center"
                  style={{ background: scene.fallbackGradient }}
                >
                  {variant === 'attackers' ? (
                    <ScoreAssistIcon className="w-7 h-7 text-white/75" />
                  ) : (
                    <PlayerCardIcon className="w-7 h-7 text-white/75" />
                  )}
                  <span className="text-sm font-semibold text-white/90">{scene.caption}</span>
                </div>
              )}

              {/* Bottom readability scrim + caption & counter travel with each frame */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/82 via-black/38 to-transparent"
              />
              <figcaption className="pointer-events-none absolute inset-x-0 bottom-0 px-5 sm:px-8 pb-4 pr-20 flex items-center gap-3 text-white/95">
                <span className="text-xs sm:text-sm font-semibold tracking-wide truncate">
                  {scene.caption}
                </span>
                <span className="font-mono-num text-[11px] font-semibold text-white/75 shrink-0">
                  {String(displayIdx + 1).padStart(2, '0')} / {String(scenes.length).padStart(2, '0')}
                </span>
              </figcaption>

              {/* Hairline active frame segments */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 flex gap-1 px-5 sm:px-8 pb-1.5"
              >
                {scenes.map((seg, segIdx) => (
                  <div
                    key={seg.id}
                    className="h-[2px] flex-1 rounded-full overflow-hidden bg-white/25"
                  >
                    <div
                      className="h-full bg-white/95"
                      style={{ opacity: segIdx === displayIdx ? 1 : 0 }}
                    />
                  </div>
                ))}
              </div>
            </figure>
          );
        })}
      </div>

      {/* Explicit user Play / Pause toggle */}
      <button
        type="button"
        onClick={() => setIsPlaying((prev) => !prev)}
        aria-pressed={!isPlaying}
        aria-label={isPlaying ? 'Pause action reel' : 'Play action reel'}
        className="absolute right-3 sm:right-5 bottom-3 z-10 w-11 h-11 rounded-full flex items-center justify-center text-white bg-black/50 hover:bg-black/70 backdrop-blur-sm transition-colors cursor-pointer"
      >
        {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>
    </div>
  );
};
