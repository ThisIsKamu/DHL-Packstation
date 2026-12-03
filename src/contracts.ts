export type Size = 'S' | 'M' | 'L' | 'XL';
export type Live = { counts: Partial<Record<Size, number>>; timestamp: string | null };
export type Station = { number: string; city: string; address: string; postalCode?: string };
export type StationDetails = {
  address: string;
  capacity: unknown;
  weekly: unknown;
  coordinates?: { latitude: number; longitude: number };
  live?: Live | null;
  liveError?: boolean;
};
