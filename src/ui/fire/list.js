// What is in this folder (see CREDITS.md). The vessels and the scene come from Blender, the flames from a small fluid of burning gas.
// For every loop: how many seconds it takes, and in px its size, where its root is, and how high the flame usually stands.
export const FLAMES = {
  'flame-0': { seconds: 2.4, size: [156, 209], root: [78, 195], tall: 177 },
  'flame-1': { seconds: 2.4, size: [132, 199], root: [66, 185], tall: 155 },
  'flame-2': { seconds: 2.4, size: [110, 177], root: [55, 163], tall: 134 },
  'flame-3': { seconds: 2.4, size: [96, 163], root: [48, 149], tall: 121 },
  'flame-4': { seconds: 2.4, size: [68, 130], root: [34, 116], tall: 96 },
  wisp: { seconds: 2.4, size: [64, 96], root: [32, 84], tall: 54 },
  smoke: { seconds: 4, size: [120, 150], root: [60, 140], tall: 132 },
};
// For every vessel, in px from its foot: rim: where the root of the flame stands; opening: [x, y, half width, half height] of its mouth;
// candles: [x, y, height] of small flames of its own.
export const VESSELS = [
  { rim: 40, opening: [0.0, -42.2, 41.3, 6.9] },
  { rim: 54, opening: [0.0, -58.5, 50.7, 6.1] },
  { rim: 50, opening: [0.0, -53.1, 54.6, 7.3] },
  { rim: 50, opening: [0.0, -51.0, 53.6, 7.6] },
  { rim: 57, opening: [0.0, -56.8, 30.7, 4.7] },
  { rim: 56, opening: [0.0, -55.8, 40.0, 5.2] },
  { rim: 58, opening: [0.0, -57.6, 43.8, 5.4] },
  { rim: 60, opening: [0.0, -59.5, 43.3, 5.1], candles: [[75.1, -41.6, 8.1], [-75.1, -41.6, 8.1], [69.2, -93.6, 7.6], [-69.2, -93.6, 7.6], [73.8, -130.6, 7.2], [-73.8, -130.6, 7.2], [67.2, -166.6, 6.8], [-67.2, -166.6, 6.8]] },
];
