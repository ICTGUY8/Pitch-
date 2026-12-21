export interface TierMeta {
  id: string;
  name: string;
  subtitle: string;
  defaultLegs: number;
}

export const MULTI_PICK_TIERS: TierMeta[] = [
  { id: '3', name: 'Compact', subtitle: '2 to 3 picks, tight focus', defaultLegs: 3 },
  { id: '5', name: 'Balanced', subtitle: '3 to 4 picks, steady spread', defaultLegs: 4 },
  { id: '10', name: 'Wide', subtitle: '4 to 5 picks, wider card', defaultLegs: 5 },
  { id: '20', name: 'Extended', subtitle: '5 to 7 picks, full slate', defaultLegs: 6 },
];

export const SPECIAL_PICK_TIERS: TierMeta[] = [
  { id: '2', name: 'Pair', subtitle: '2 standout picks, focused pair', defaultLegs: 2 },
  { id: '3', name: 'Trio', subtitle: '2 to 3 strong picks', defaultLegs: 3 },
  { id: '5', name: 'Focus', subtitle: '3 to 4 balanced picks', defaultLegs: 4 },
  { id: '10', name: 'Extended', subtitle: '4 to 6 wider picks', defaultLegs: 5 },
];

export function getTierName(
  targetGroup: string,
  kind: 'STANDARD' | 'SPECIAL' = 'STANDARD'
): string {
  const pool = kind === 'SPECIAL' ? SPECIAL_PICK_TIERS : MULTI_PICK_TIERS;
  const found = pool.find((t) => t.id === String(targetGroup));
  return found ? found.name : kind === 'SPECIAL' ? 'Special' : 'Multi-Pick';
}
