export interface TierMeta {
  id: string;
  name: string;
  subtitle: string;
  defaultLegs: number;
}

export const SPECIAL_PICK_TIERS: TierMeta[] = [
  { id: '2', name: 'Pair', subtitle: '2 standout picks, focused pair', defaultLegs: 2 },
  { id: '3', name: 'Trio', subtitle: '2 to 3 strong picks', defaultLegs: 3 },
  { id: '5', name: 'Focus', subtitle: '3 to 4 balanced picks', defaultLegs: 4 },
  { id: '10', name: 'Extended', subtitle: '4 to 6 wider picks', defaultLegs: 5 },
];

export function getTierName(targetGroup: string): string {
  const found = SPECIAL_PICK_TIERS.find((t) => t.id === String(targetGroup));
  return found ? found.name : 'Special';
}
