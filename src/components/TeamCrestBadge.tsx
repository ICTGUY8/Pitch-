import React from 'react';
import { teamBadgeClasses, teamInitials } from '../utils/formatting';

interface TeamCrestBadgeProps {
  teamName: string;
  size?: 'sm' | 'md' | 'lg';
}

export const TeamCrestBadge: React.FC<TeamCrestBadgeProps> = ({ teamName, size = 'md' }) => {
  const dims =
    size === 'sm'
      ? 'h-8 w-8 text-[10px] rounded-xl'
      : size === 'lg'
        ? 'h-12 w-12 text-sm rounded-2xl'
        : 'h-10 w-10 text-xs rounded-xl';

  return (
    <div
      className={`${dims} ${teamBadgeClasses(teamName)} shrink-0 border flex items-center justify-center font-display font-extrabold tracking-tight select-none shadow-xs`}
      title={teamName}
    >
      {teamInitials(teamName)}
    </div>
  );
};
