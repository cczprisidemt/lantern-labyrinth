// The twelve campaign depths, the daily maze and endless descent.
//
// Each depth has its own palette and pressure: bigger mazes, a tighter lantern
// radius, more sentries on patrol and more spike traps, while the braid factor
// (loops to flee through) slowly shrinks. Par times feed the star rating.

export const THEMES = [
  { name: 'The Ember Cellars', wall: '#8a5a33', wallEdge: '#c98d4e', floorA: '#2e2118', floorB: '#261b12', accent: '#ffb35c', fog: '10,6,3' },
  { name: 'Verdigris Vaults', wall: '#3f7d6b', wallEdge: '#6fc7a8', floorA: '#16241f', floorB: '#111c18', accent: '#7fe0bd', fog: '4,12,10' },
  { name: 'Moonlit Cloister', wall: '#5a6b9e', wallEdge: '#93a7dd', floorA: '#1a2033', floorB: '#141a2a', accent: '#bcd0ff', fog: '6,8,18' },
  { name: 'The Crimson Deep', wall: '#8e3b3b', wallEdge: '#d96a5e', floorA: '#2b1616', floorB: '#221111', accent: '#ff9a7a', fog: '16,5,5' },
  { name: 'Frostbite Galleries', wall: '#6d93b8', wallEdge: '#a8d2f2', floorA: '#1c2733', floorB: '#151f29', accent: '#cdeaff', fog: '8,14,22' },
  { name: 'The Amber Warren', wall: '#9c7a26', wallEdge: '#e3b84e', floorA: '#2c2310', floorB: '#231b0c', accent: '#ffd76e', fog: '16,11,3' },
  { name: 'Violet Ossuary', wall: '#6b4a8e', wallEdge: '#a37fd1', floorA: '#211830', floorB: '#1a1226', accent: '#cfa8ff', fog: '11,6,20' },
  { name: 'Jade Cisterns', wall: '#3d7a4a', wallEdge: '#6fbf7f', floorA: '#16261a', floorB: '#111d14', accent: '#9fe8a8', fog: '5,14,8' },
  { name: 'Obsidian Choir', wall: '#4a4a58', wallEdge: '#8b8ba3', floorA: '#1b1b22', floorB: '#141419', accent: '#d8d8f0', fog: '6,6,10' },
  { name: 'Gilded Undercroft', wall: '#a8842c', wallEdge: '#f0cd6a', floorA: '#2e2510', floorB: '#241c0c', accent: '#ffe28a', fog: '17,12,3' },
  { name: 'Stormglass Halls', wall: '#3a6b8e', wallEdge: '#6ab3d9', floorA: '#15242f', floorB: '#101b24', accent: '#9adcff', fog: '5,11,17' },
  { name: 'The Starless Heart', wall: '#7a2e4d', wallEdge: '#c65a86', floorA: '#28121d', floorB: '#1f0e16', accent: '#ff9ec4', fog: '14,4,10' },
];

// w, h: maze size in cells. fog: lantern radius in cells at full oil.
// sentries / spikes: hazard counts. braid: loop factor. par: seconds.
export const CAMPAIGN = [
  { w: 15, h: 15, fog: 5.4, sentries: 0, spikes: 0, braid: 0.55, par: 90 },
  { w: 17, h: 15, fog: 5.2, sentries: 1, spikes: 2, braid: 0.5, par: 110 },
  { w: 17, h: 17, fog: 5.0, sentries: 1, spikes: 4, braid: 0.5, par: 125 },
  { w: 19, h: 17, fog: 4.8, sentries: 2, spikes: 5, braid: 0.45, par: 140 },
  { w: 19, h: 19, fog: 4.6, sentries: 2, spikes: 7, braid: 0.45, par: 155 },
  { w: 21, h: 19, fog: 4.4, sentries: 3, spikes: 8, braid: 0.4, par: 175 },
  { w: 21, h: 21, fog: 4.2, sentries: 3, spikes: 10, braid: 0.4, par: 195 },
  { w: 23, h: 21, fog: 4.0, sentries: 4, spikes: 11, braid: 0.35, par: 215 },
  { w: 23, h: 23, fog: 3.8, sentries: 4, spikes: 13, braid: 0.35, par: 240 },
  { w: 25, h: 23, fog: 3.6, sentries: 5, spikes: 15, braid: 0.3, par: 265 },
  { w: 27, h: 25, fog: 3.4, sentries: 5, spikes: 17, braid: 0.3, par: 295 },
  { w: 29, h: 27, fog: 3.2, sentries: 6, spikes: 20, braid: 0.25, par: 330 },
];

export function campaignLevel(index) {
  const base = CAMPAIGN[index];
  return {
    mode: 'campaign',
    index,
    title: 'Depth ' + (index + 1) + ' · ' + THEMES[index].name,
    theme: THEMES[index],
    seed: 'lantern-campaign-' + (index + 1),
    ...base,
  };
}

// The daily maze: one seed per calendar day, mid-campaign pressure.
export function dailyLevel(date) {
  const stamp = date.getFullYear() + '-' + (date.getMonth() + 1) + '-' + date.getDate();
  const themeIdx = (date.getDate() + date.getMonth() * 3) % THEMES.length;
  return {
    mode: 'daily',
    index: 0,
    title: 'Daily Maze · ' + stamp,
    theme: THEMES[themeIdx],
    seed: 'lantern-daily-' + stamp,
    w: 21, h: 21, fog: 4.3, sentries: 3, spikes: 9, braid: 0.4, par: 200,
  };
}

// Endless descent: each floor grows until it caps, hazards keep climbing.
export function endlessLevel(floor) {
  const themeIdx = (floor - 1) % THEMES.length;
  const grow = Math.min(floor - 1, 8);
  return {
    mode: 'endless',
    index: floor - 1,
    title: 'Endless · Floor ' + floor + ' · ' + THEMES[themeIdx].name,
    theme: THEMES[themeIdx],
    seed: 'lantern-endless-' + floor + '-' + Date.now(),
    w: 15 + grow * 2,
    h: 15 + grow * 2,
    fog: Math.max(3.0, 5.4 - floor * 0.22),
    sentries: Math.min(8, Math.floor(floor * 0.8)),
    spikes: Math.min(24, floor * 2),
    braid: Math.max(0.22, 0.55 - floor * 0.03),
    par: 90 + floor * 22,
  };
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
