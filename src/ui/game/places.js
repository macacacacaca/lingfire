// The place and the colors of every realm. All drawings take their colors from here.
//   sky: top, middle, horizon        ridges: far, middle, near      mist: thin fog between the layers
//   light: moon, halo, rim light     qi: the energy, glows          qiDeep: the same, darker and stronger
//   robe: lit side, middle, shadow   trim: belts, seams, metal      enemy: glow of monsters and the boss
export const PLACES = [
  { name: '竹林', sky: ['#060d10', '#0d2023', '#1f4a45'], ridges: ['#16383a', '#0f2829', '#081617'], mist: '#4f8f84', light: '#d9f5e8', qi: '#6ff0c8', qiDeep: '#1fa37f', robe: ['#e6e0cf', '#a39d8d', '#4c4a45'], trim: '#6ff0c8', enemy: '#ffb35c' },
  { name: '寒潭', sky: ['#050c17', '#0c2340', '#2b628a'], ridges: ['#17405f', '#0e2a42', '#071625'], mist: '#5f9cc4', light: '#dcefff', qi: '#62c4ff', qiDeep: '#1d7fd0', robe: ['#bfe0f5', '#6596ba', '#23405c'], trim: '#e9f7ff', enemy: '#ff8f6b' },
  { name: '金頂', sky: ['#120a18', '#41222f', '#c0733c'], ridges: ['#6b3a34', '#3c2028', '#190e16'], mist: '#d69a5c', light: '#ffe9b5', qi: '#ffcf57', qiDeep: '#d98a14', robe: ['#ffe1a1', '#c98b3a', '#5a3420'], trim: '#ffd977', enemy: '#ff5a4d' },
  { name: '紫雲海', sky: ['#0b0819', '#2a1b52', '#7a4fb3'], ridges: ['#49317c', '#2b1c50', '#120c26'], mist: '#a583da', light: '#eee0ff', qi: '#c39bff', qiDeep: '#7a45e0', robe: ['#e2d3ff', '#8d6fc4', '#38275f'], trim: '#ffd6f2', enemy: '#ff5fa8' },
  { name: '赤霞谷', sky: ['#140609', '#4d1420', '#c94a3a'], ridges: ['#74242a', '#43131d', '#1a080d'], mist: '#e07a5c', light: '#ffe0cc', qi: '#ff7a5c', qiDeep: '#cf2f2a', robe: ['#ffcdb8', '#b9493f', '#4b1520'], trim: '#ffc66b', enemy: '#ffd34d' },
  { name: '星墟', sky: ['#03040a', '#0a0f2e', '#27337f'], ridges: ['#1d2763', '#111842', '#070a1e'], mist: '#5566c9', light: '#dfe6ff', qi: '#8ea0ff', qiDeep: '#4453e6', robe: ['#c9d2ff', '#5865b8', '#1f2658'], trim: '#7ff3ff', enemy: '#ff6fd8' },
  { name: '極光原', sky: ['#030d0e', '#0a322f', '#26907a'], ridges: ['#17594f', '#0d3835', '#061a1b'], mist: '#7fe0cb', light: '#e6fff8', qi: '#5ff5cf', qiDeep: '#15a890', robe: ['#d8fff4', '#58ab9c', '#1b4a48'], trim: '#ff9fe0', enemy: '#ff7d9c' },
  { name: '天宮', sky: ['#120a05', '#4a2e12', '#c98f3a'], ridges: ['#7c5222', '#43290f', '#1a0f05'], mist: '#eebd6c', light: '#fff6da', qi: '#ffe596', qiDeep: '#e3a11f', robe: ['#fff7e0', '#d8ac5a', '#6b4718'], trim: '#ff8a5c', enemy: '#7fd4ff' },
  { name: '九霄雷池', sky: ['#050509', '#171730', '#454a86'], ridges: ['#30345f', '#1c1e3b', '#0a0b17'], mist: '#8d95dd', light: '#f0f3ff', qi: '#b9c6ff', qiDeep: '#5a6cff', robe: ['#eef1ff', '#7b84c0', '#2b2f58'], trim: '#ffe66b', enemy: '#c77dff' },
  { name: '天門', sky: ['#121a42', '#4f5fb4', '#f2bf98'], ridges: ['#8582c4', '#505699', '#222856'], mist: '#f3d3c0', light: '#ffffff', qi: '#fff0b3', qiDeep: '#ffb84d', robe: ['#ffffff', '#cfd6f5', '#6d78b4'], trim: '#ffd15c', enemy: '#ff7a9c' },
];
