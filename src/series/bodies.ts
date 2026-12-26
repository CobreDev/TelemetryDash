// Sanctioning bodies shown in the top-right switcher, the only series choice for now. Each series profile belongs to one.
export const BODIES = [
  { id: 'nascar', name: 'NASCAR', available: true },
  { id: 'imsa', name: 'IMSA', available: true },
] as const;
export type BodyId = (typeof BODIES)[number]['id'];
