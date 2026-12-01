/**
 * Pixel-art portraits (12×12) for the selectable characters in shared/characters.json.
 * Each row is a string of palette keys; '.' is transparent.
 * Shared keys: O outline/ink · E eye · W white · S skin · C blush. The rest are per character.
 */

const INK = 'var(--color-ink)';
const BASE = { O: INK, E: INK, W: 'oklch(100% 0 0)', S: 'oklch(86% 0.06 60)', C: 'var(--color-acc-soft)' };

export const SPRITES = {
  // Бөх — wrestler: pointed malgai hat, open zodog vest
  bokh: {
    pal: { H: 'oklch(58% 0.19 25)', h: 'oklch(35% 0.08 265)', Y: 'var(--color-sun)', B: 'oklch(55% 0.16 255)' },
    grid: [
      '.....YY.....',
      '....OHHO....',
      '...OHHHHO...',
      '..OhhhhhhO..',
      '.OOSSSSSSOO.',
      '.OSSSSSSSSO.',
      '.OSESSSSESO.',
      '.OSCSSSSCSO.',
      '..OSSWWSSO..',
      '.OBBOSSOBBO.',
      'OBBBOSSOBBBO',
      'OBBBOSSOBBBO',
    ],
  },
  // Харваач — archer: feathered hair, quiver strap
  archer: {
    pal: { H: 'oklch(42% 0.07 50)', Y: 'var(--color-sun-2)', B: 'oklch(58% 0.13 150)' },
    grid: [
      '........Y...',
      '...OOOOOYO..',
      '..OHHHHHHYO.',
      '.OHHHHHHHHO.',
      '.OHSSSSSSHO.',
      '.OSSESSESSO.',
      '.OSCSSSSCSO.',
      '..OSSSSSSO..',
      '...OOSSOO...',
      '.OBBBBBYYBO.',
      'OBBBBBYYBBBO',
      'OBBBBYYBBBBO',
    ],
  },
  // Банхар — Mongolian Bankhar guardian dog: black coat, tan "four eyes" brows, red collar
  basar: {
    pal: {
      F: 'oklch(24% 0.02 260)', // black-charcoal coat
      f: 'oklch(34% 0.02 260)', // fur highlight
      T: 'oklch(72% 0.14 68)',  // tan "four eyes" spots & muzzle
      R: 'oklch(55% 0.22 25)',  // traditional red collar
      W: 'oklch(94% 0.01 80)',  // white chest tuft
    },
    grid: [
      '..OOOOOOOO..',
      '.OOfFFFFfOO.',
      'OOFfFFFFfFOO',
      'OFOFTFFTFOFO',
      'OFOFEFFEFOFO',
      'OOFTTTTTTFOO',
      '.OOFTOOTFOO.',
      '..OOFFFFOO..',
      '..OORRRROO..',
      '.OOFTTTTFOO.',
      'OFFFTTTTFFFO',
      'OFFFTWWTFFFO',
    ],
  },
  // Бөө — shaman: feathered headdress whose fringe hides the eyes
  shaman: {
    pal: { H: 'oklch(35% 0.05 40)', h: 'oklch(48% 0.1 30)', Y: 'var(--color-sun)', B: 'oklch(42% 0.1 260)' },
    grid: [
      '..Y.Y..Y.Y..',
      '..YOYOOYOY..',
      '.OHHHHHHHHO.',
      '.OhHhHhHhHO.',
      '.OhhhhhhhhO.',
      '.OhhhhhhhhO.',
      '.OSSSSSSSSO.',
      '.OSCSSSSCSO.',
      '..OSSOOSSO..',
      '.OBYBBBBYBO.',
      'OBBYBBBBYBBO',
      'OBBBYBBYBBBO',
    ],
  },
  // Ninja — hood and mask, red headband with tails
  ninja: {
    pal: { H: 'oklch(34% 0.05 280)', A: 'var(--color-acc)', B: 'oklch(30% 0.05 280)', b: 'oklch(60% 0.02 280)' },
    grid: [
      '...OOOOOO...',
      '..OHHHHHHO..',
      '.OHHHHHHHHO.',
      '.OAAAAAAAAOA',
      '.OHSSSSSSHOA',
      '.OHSESSESHO.',
      '.OHHHHHHHHO.',
      '..OHHHHHHO..',
      '..OOHHHHOO..',
      '.OBBBbbBBBO.',
      'OBBBBbbBBBBO',
      'OBBBBbbBBBBO',
    ],
  },
  // Mage — tilted pointy hat
  mage: {
    pal: { H: 'oklch(45% 0.16 300)', Y: 'var(--color-sun)', B: 'var(--color-pri)' },
    grid: [
      '......OO....',
      '.....OHHO...',
      '....OHHHHO..',
      '...OHHHHHO..',
      '..OYYYYYYYO.',
      'OHHHHHHHHHHO',
      '.OSSESSESSO.',
      '.OSCSSSSCSO.',
      '..OSSSSSSO..',
      '.OBBBYYBBBO.',
      'OBBBBYYBBBBO',
      'OBBBBYYBBBBO',
    ],
  },
  // Robo — antenna and glowing visor
  robo: {
    pal: { H: 'oklch(80% 0.02 260)', h: 'oklch(62% 0.03 260)', Y: 'var(--color-mint)', B: 'oklch(68% 0.04 260)' },
    grid: [
      '.....Y......',
      '.....O......',
      '..OOOOOOOO..',
      '.OHHHHHHHHO.',
      '.OHOOOOOOHO.',
      '.OHOYOOYOHO.',
      '.OHOOOOOOHO.',
      '.OHHHhhHHHO.',
      '..OOOOOOOO..',
      '.OBBBhhBBBO.',
      'OBBBBhhBBBBO',
      'OBBBBhhBBBBO',
    ],
  },
  // Neko — lucky cat with a bell
  neko: {
    pal: { H: 'oklch(78% 0.13 60)', A: 'var(--color-acc)', Y: 'var(--color-sun)', B: 'oklch(97% 0.01 90)' },
    grid: [
      '.OO......OO.',
      '.OHO....OHO.',
      '.OHHOOOOHHO.',
      '.OHHHHHHHHO.',
      'OHHHHHHHHHHO',
      'OHHEHHHHEHHO',
      'OHCHHAAHHCHO',
      '.OHHHOOHHHO.',
      '..OOHHHHOO..',
      '.OBBBBBBBBO.',
      'OBBBBYYBBBBO',
      'OBBBBBBBBBBO',
    ],
  },
};

/** Merge each row into horizontal runs of the same colour → few <rect>s per sprite. */
export function spriteRects(id) {
  const sprite = SPRITES[id];
  if (!sprite) return [];
  const pal = { ...BASE, ...sprite.pal };
  const rects = [];
  sprite.grid.forEach((row, y) => {
    for (let x = 0; x < row.length;) {
      const k = row[x];
      let w = 1;
      while (row[x + w] === k) w++;
      if (k !== '.') rects.push({ x, y, w, fill: pal[k] });
      x += w;
    }
  });
  return rects;
}
