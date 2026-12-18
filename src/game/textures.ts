import * as THREE from 'three';
import { ATLAS_TILES, BlockId, CREATIVE_CATALOG, getBlockDef } from './blocks';
import { mulberry32 } from './noise';

export const ATLAS_GRID = 16;
export const TILE_PX = 16;
export const ATLAS_PX = ATLAS_GRID * TILE_PX; // 256x256

type TilePainter = (
  put: (x: number, y: number, color: string) => void,
  rand: () => number,
) => void;

function pick<T>(arr: readonly T[], rand: () => number): T {
  return arr[Math.floor(rand() * arr.length)];
}

const TILE_PAINTERS: Record<number, TilePainter> = {
  [ATLAS_TILES.GRASS_TOP]: (put, rand) => {
    const palette = ['#54a336', '#62b541', '#4a912e', '#6ec44b', '#529c35'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        put(x, y, pick(palette, rand));
      }
    }
    for (let i = 0; i < 22; i++) {
      const x = Math.floor(rand() * 16);
      const y = Math.floor(rand() * 15);
      put(x, y, '#7fd656');
      put(x, y + 1, '#3e7c24');
    }
  },

  [ATLAS_TILES.GRASS_SIDE]: (put, rand) => {
    const dirt = ['#8b5e3c', '#7c5133', '#986945', '#6e472c'];
    const grass = ['#57a538', '#66b944', '#4a902d', '#75ca4f'];
    const overhang = [4, 5, 4, 3, 5, 6, 4, 3, 4, 5, 5, 3, 4, 6, 4, 3];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        if (y < overhang[x]) {
          put(x, y, y === overhang[x] - 1 ? '#3e7825' : pick(grass, rand));
        } else {
          const c = pick(dirt, rand);
          put(x, y, rand() < 0.09 ? '#62666d' : c);
        }
      }
    }
  },

  [ATLAS_TILES.DIRT]: (put, rand) => {
    const dirt = ['#8a5d3b', '#794f31', '#976744', '#6b452a', '#825737'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        put(x, y, rand() < 0.08 ? '#61666e' : pick(dirt, rand));
      }
    }
  },

  [ATLAS_TILES.STONE]: (put, rand) => {
    const greys = ['#7c8188', '#8b9097', '#70757c', '#959aa2', '#666b72'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        put(x, y, pick(greys, rand));
      }
    }
    for (let row = 3; row < 16; row += 5) {
      for (let x = 0; x < 16; x++) {
        if (rand() > 0.22) put(x, row, '#5b6067');
        if (row > 0 && rand() > 0.48) put(x, row - 1, '#9fa5ad');
      }
    }
  },

  [ATLAS_TILES.COBBLESTONE]: (put, rand) => {
    const stones = ['#7a7f86', '#8a8f96', '#6d7279', '#9499a0'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const mortar =
          y === 0 ||
          y === 5 ||
          y === 11 ||
          (y < 5 && (x === 0 || x === 8)) ||
          (y >= 5 && y < 11 && (x === 4 || x === 12)) ||
          (y >= 11 && (x === 1 || x === 9));
        if (mortar) {
          put(x, y, '#474b52');
        } else {
          const highlight = y === 1 || y === 6 || y === 12;
          put(x, y, highlight ? '#a1a6ad' : pick(stones, rand));
        }
      }
    }
  },

  [ATLAS_TILES.SAND]: (put, rand) => {
    const sand = ['#dfd098', '#d7c68b', '#e6d8a3', '#ccb97d'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const ripple = (x + y * 2) % 8 === 0;
        put(x, y, ripple ? '#e9ddb0' : pick(sand, rand));
      }
    }
  },

  [ATLAS_TILES.GRAVEL]: (put, rand) => {
    const pebbles = ['#84807c', '#6e6a66', '#9b9691', '#5a5754', '#a8a29c', '#77726e'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        put(x, y, pick(pebbles, rand));
      }
    }
    // Distinct pebble clusters
    for (let i = 0; i < 16; i++) {
      const px = Math.floor(rand() * 14);
      const py = Math.floor(rand() * 14);
      const hi = rand() > 0.5 ? '#b3ada7' : '#53504d';
      put(px, py, hi);
      put(px + 1, py, hi);
      put(px, py + 1, '#686461');
    }
  },

  [ATLAS_TILES.WATER]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const wave = ((x + y * 2) % 7 === 0 || (x - y + 16) % 9 === 0) && rand() > 0.35;
        if (wave) {
          put(x, y, 'rgba(130, 205, 248, 0.85)');
        } else {
          const b = 185 + Math.floor(rand() * 28);
          const g = 128 + Math.floor(rand() * 24);
          put(x, y, `rgba(42, ${g}, ${b}, 0.78)`);
        }
      }
    }
  },

  [ATLAS_TILES.OAK_LOG_TOP]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const dx = Math.abs(x - 7.5);
        const dy = Math.abs(y - 7.5);
        const ring = Math.max(dx, dy);
        if (ring > 6.5) {
          put(x, y, rand() > 0.4 ? '#563920' : '#432a17');
        } else if (Math.floor(ring) % 2 === 0) {
          put(x, y, '#c49862');
        } else {
          put(x, y, '#a07647');
        }
      }
    }
  },

  [ATLAS_TILES.OAK_LOG_SIDE]: (put, rand) => {
    const bark = ['#69472b', '#5c3c23', '#775233', '#4d321c'];
    for (let x = 0; x < 16; x++) {
      const darkStripe = x % 4 === 0 || x % 4 === 3;
      for (let y = 0; y < 16; y++) {
        if (darkStripe && rand() > 0.25) {
          put(x, y, '#432b17');
        } else {
          put(x, y, pick(bark, rand));
        }
      }
    }
  },

  [ATLAS_TILES.OAK_LEAVES]: (put, rand) => {
    const leaves = ['#3d782b', '#498b34', '#2f6120', '#569c3e', '#366c26'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        // Subtle cutout gaps visible when Fancy graphics enables alphaTest > 0
        const isGap = (x * 5 + y * 7) % 13 === 0 && x > 0 && x < 15 && y > 0 && y < 15;
        if (isGap) {
          put(x, y, 'rgba(34, 68, 24, 0.25)');
          continue;
        }
        const shadowCluster = (x * 3 + y * 5) % 7 === 0;
        put(x, y, shadowCluster ? '#26501a' : pick(leaves, rand));
      }
    }
  },

  [ATLAS_TILES.OAK_PLANKS]: (put, rand) => {
    const wood = ['#be9258', '#b1854d', '#c79b61', '#a57943'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const seamH = y % 4 === 0;
        const seamV = (Math.floor(y / 4) % 2 === 0 && x === 8) || (Math.floor(y / 4) % 2 === 1 && x === 2);
        if (seamH || seamV) {
          put(x, y, '#7d5a31');
        } else if (y % 4 === 1) {
          put(x, y, '#d2a870');
        } else {
          put(x, y, pick(wood, rand));
        }
      }
    }
  },

  [ATLAS_TILES.BRICK]: (put, rand) => {
    const reds = ['#9f4a3a', '#ad5241', '#8e4032', '#b55c4a'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const row = Math.floor(y / 4);
        const mortarH = y % 4 === 0;
        const offset = (row % 2) * 4;
        const mortarV = (x + offset) % 8 === 0;
        if (mortarH || mortarV) {
          put(x, y, '#cbc6bc');
        } else {
          put(x, y, y % 4 === 1 ? '#be6451' : pick(reds, rand));
        }
      }
    }
  },

  [ATLAS_TILES.GLASS]: (put) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const border = x === 0 || x === 15 || y === 0 || y === 15;
        const innerHighlight = (x === 1 && y >= 1 && y <= 14) || (y === 1 && x >= 1 && x <= 14);
        const glint =
          (x === 3 && y === 3) ||
          (x === 4 && y === 2) ||
          (x === 2 && y === 4) ||
          (x === 12 && y === 12) ||
          (x === 11 && y === 13);
        if (border) {
          put(x, y, 'rgba(176, 224, 240, 0.94)');
        } else if (innerHighlight) {
          put(x, y, 'rgba(222, 246, 255, 0.38)');
        } else if (glint) {
          put(x, y, 'rgba(244, 253, 255, 0.9)');
        }
        // Leave center interior 100% transparent so glass panes & windows are crystal clear!
      }
    }
  },

  [ATLAS_TILES.SNOW]: (put, rand) => {
    const snow = ['#eef5fb', '#e5eff7', '#f7fbff', '#dce8f2'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        put(x, y, pick(snow, rand));
      }
    }
  },

  [ATLAS_TILES.SNOW_SIDE]: (put, rand) => {
    const dirt = ['#875e40', '#7a5337', '#946848', '#6f4b31'];
    const snow = ['#eef5fb', '#e2edf6', '#f7fbff'];
    const overhang = [5, 6, 5, 4, 6, 7, 5, 4, 5, 6, 5, 4, 5, 6, 5, 4];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        if (y < overhang[x]) {
          put(x, y, y === overhang[x] - 1 ? '#c8d9e8' : pick(snow, rand));
        } else {
          put(x, y, pick(dirt, rand));
        }
      }
    }
  },

  [ATLAS_TILES.COAL_ORE]: (put, rand) => {
    TILE_PAINTERS[ATLAS_TILES.STONE](put, rand);
    const specks = [
      [3, 4], [4, 4], [4, 5], [10, 3], [11, 3], [11, 4],
      [6, 10], [7, 10], [7, 11], [12, 11], [13, 12], [2, 12],
    ];
    for (const [x, y] of specks) {
      put(x, y, '#24272c');
      put(Math.min(15, x + 1), y, '#353940');
    }
  },

  [ATLAS_TILES.IRON_ORE]: (put, rand) => {
    TILE_PAINTERS[ATLAS_TILES.STONE](put, rand);
    const specks = [
      [3, 3], [4, 3], [4, 4], [11, 4], [12, 4], [11, 5],
      [5, 10], [6, 10], [6, 11], [10, 11], [11, 12], [3, 12],
    ];
    for (const [x, y] of specks) {
      put(x, y, '#cfa789');
      put(Math.min(15, x + 1), y, '#b3886a');
    }
  },

  [ATLAS_TILES.GOLD_ORE]: (put, rand) => {
    TILE_PAINTERS[ATLAS_TILES.STONE](put, rand);
    const specks = [
      [3, 4], [4, 4], [4, 5], [11, 3], [12, 4],
      [6, 9], [7, 10], [11, 11], [12, 12], [3, 12],
    ];
    for (const [x, y] of specks) {
      put(x, y, '#f4d35e');
      put(Math.min(15, x + 1), y, '#cf9d28');
    }
  },

  [ATLAS_TILES.GLOWSTONE]: (put, rand) => {
    const amber = ['#f7d979', '#ffec9e', '#e3ad45', '#fff4c2', '#c78a2b'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const frame = x === 0 || x === 15 || y === 0 || y === 15;
        put(x, y, frame ? '#9b6b27' : pick(amber, rand));
      }
    }
  },

  [ATLAS_TILES.BEDROCK]: (put, rand) => {
    const dark = ['#25272c', '#34373e', '#1a1c20', '#41454d'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        put(x, y, pick(dark, rand));
      }
    }
  },

  [ATLAS_TILES.TNT_TOP]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const outer = x === 0 || x === 15 || y === 0 || y === 15;
        const inner = x >= 2 && x <= 13 && y >= 2 && y <= 13;
        if (outer) {
          put(x, y, '#8f221b');
        } else if (!inner) {
          put(x, y, '#c93326');
        } else {
          // Bundled dynamite top caps & black fuse center
          const cap = x % 3 === 0 || y % 3 === 0;
          put(x, y, cap ? '#91231b' : rand() > 0.4 ? '#d94534' : '#e85b48');
        }
      }
    }
    // Central white/charcoal fuse cord
    for (let y = 6; y <= 9; y++) {
      for (let x = 6; x <= 9; x++) {
        put(x, y, (x + y) % 2 === 0 ? '#222428' : '#3a3d42');
      }
    }
    put(7, 7, '#ece9df');
    put(8, 8, '#d4cec0');
  },

  [ATLAS_TILES.TNT_BOTTOM]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const seam = x % 4 === 0 || y % 4 === 0;
        put(x, y, seam ? '#7a1c15' : rand() > 0.5 ? '#c43225' : '#b32a1f');
      }
    }
  },

  [ATLAS_TILES.TNT_SIDE]: (put, rand) => {
    const reds = ['#d13426', '#bf2c1f', '#df3f30', '#a9241a'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        if (y >= 5 && y <= 10) {
          // Classic white center band
          put(x, y, y === 5 || y === 10 ? '#d8d5cc' : '#f2f0ea');
        } else {
          const stickSeam = x % 4 === 0;
          put(x, y, stickSeam ? '#7a1b14' : pick(reds, rand));
        }
      }
    }
    // Crisp 3x5 pixel letters "T N T" centered in the white band (y=6..9)
    const pixels: Array<[number, number]> = [
      // T (x=2..4)
      [2, 6], [3, 6], [4, 6], [3, 7], [3, 8], [3, 9],
      // N (x=6..9)
      [6, 6], [6, 7], [6, 8], [6, 9], [7, 7], [8, 8], [9, 6], [9, 7], [9, 8], [9, 9],
      // T (x=11..13)
      [11, 6], [12, 6], [13, 6], [12, 7], [12, 8], [12, 9],
    ];
    for (const [px, py] of pixels) {
      put(px, py, '#17191d');
    }
  },

  [ATLAS_TILES.CRAFTING_TOP]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const border = x === 0 || x === 15 || y === 0 || y === 15;
        const gridLine = x === 5 || x === 10 || y === 5 || y === 10;
        if (border) {
          put(x, y, '#634323');
        } else if (gridLine) {
          put(x, y, '#54381d');
        } else {
          put(x, y, rand() > 0.5 ? '#c7975c' : '#ba8a50');
        }
      }
    }
  },

  [ATLAS_TILES.CRAFTING_SIDE]: (put, rand) => {
    TILE_PAINTERS[ATLAS_TILES.OAK_PLANKS](put, rand);
    // Dark oak top trim & hanging tools (saw & hammer silhouette)
    for (let x = 0; x < 16; x++) {
      put(x, 0, '#5a3c1f');
      put(x, 1, '#704c28');
      put(x, 15, '#5a3c1f');
    }
    // Saw blade on left
    for (let y = 4; y <= 11; y++) {
      put(3, y, '#a8b0ba');
      put(4, y, y % 2 === 0 ? '#cad2dc' : '#7b828c');
    }
    put(3, 3, '#6e4522');
    put(4, 3, '#6e4522');
    // Hammer on right
    for (let y = 5; y <= 11; y++) put(11, y, '#6e4522');
    for (let x = 9; x <= 13; x++) {
      put(x, 4, '#5a6069');
      put(x, 5, '#7e858f');
    }
  },

  [ATLAS_TILES.CHEST_TOP]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const frame = x <= 1 || x >= 14 || y <= 1 || y >= 14;
        if (frame) {
          put(x, y, (x === 0 || x === 15 || y === 0 || y === 15) ? '#4a3118' : '#694724');
        } else {
          put(x, y, y % 4 === 0 ? '#8c6030' : rand() > 0.5 ? '#b88240' : '#a87437');
        }
      }
    }
  },

  [ATLAS_TILES.CHEST_SIDE]: (put, rand) => {
    TILE_PAINTERS[ATLAS_TILES.CHEST_TOP](put, rand);
    // Lid seam band across row 5
    for (let x = 0; x < 16; x++) {
      put(x, 5, '#3b2612');
    }
  },

  [ATLAS_TILES.CHEST_FRONT]: (put, rand) => {
    TILE_PAINTERS[ATLAS_TILES.CHEST_SIDE](put, rand);
    // Silver-iron latch clasp centered on the lid seam
    for (let y = 4; y <= 8; y++) {
      for (let x = 6; x <= 9; x++) {
        const edge = x === 6 || x === 9 || y === 4 || y === 8;
        put(x, y, edge ? '#3c4047' : y === 6 ? '#cfd6de' : '#9ca3ad');
      }
    }
  },

  [ATLAS_TILES.TORCH_WOOD]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        put(x, y, rand() > 0.5 ? '#7a522a' : '#63401f');
      }
    }
  },

  [ATLAS_TILES.TORCH_FLAME]: (put, rand) => {
    const fire = ['#ffdd57', '#ff9f1c', '#fff4b8', '#ff7b00'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        put(x, y, pick(fire, rand));
      }
    }
  },

  [ATLAS_TILES.LAVA]: (put, rand) => {
    const magma = ['#ff5500', '#ff7b00', '#e63300', '#ffaa00', '#cc2200'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const vein = ((x * 2 + y) % 7 === 0 || (x - y * 2 + 32) % 9 === 0) && rand() > 0.35;
        put(x, y, vein ? '#ffee55' : pick(magma, rand));
      }
    }
  },

  [ATLAS_TILES.DIAMOND_ORE]: (put, rand) => {
    TILE_PAINTERS[ATLAS_TILES.STONE](put, rand);
    const specks = [
      [3, 3], [4, 3], [4, 4], [11, 3], [12, 4], [11, 5],
      [5, 10], [6, 10], [6, 11], [10, 11], [11, 12], [2, 12],
    ];
    for (const [x, y] of specks) {
      put(x, y, '#47f2f2');
      put(Math.min(15, x + 1), y, '#1ec4cf');
    }
  },

  [ATLAS_TILES.FURNACE_TOP]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const border = x === 0 || x === 15 || y === 0 || y === 15;
        const inner = x === 2 || x === 13 || y === 2 || y === 13;
        put(x, y, border ? '#494d54' : inner ? '#60656d' : rand() > 0.5 ? '#7c8188' : '#71767d');
      }
    }
  },

  [ATLAS_TILES.FURNACE_SIDE]: (put, rand) => {
    TILE_PAINTERS[ATLAS_TILES.COBBLESTONE](put, rand);
    for (let x = 0; x < 16; x++) {
      put(x, 0, '#494d54');
      put(x, 1, '#666b73');
      put(x, 15, '#494d54');
    }
  },

  [ATLAS_TILES.FURNACE_FRONT]: (put, rand) => {
    TILE_PAINTERS[ATLAS_TILES.FURNACE_SIDE](put, rand);
    // Upper smelting chamber opening
    for (let y = 3; y <= 6; y++) {
      for (let x = 3; x <= 12; x++) {
        put(x, y, y === 3 ? '#1e2024' : '#2a2d33');
      }
    }
    // Lower firebox chamber
    for (let y = 10; y <= 13; y++) {
      for (let x = 4; x <= 11; x++) {
        put(x, y, y === 10 ? '#181a1e' : '#26292f');
      }
    }
  },

  [ATLAS_TILES.FURNACE_FRONT_LIT]: (put, rand) => {
    TILE_PAINTERS[ATLAS_TILES.FURNACE_FRONT](put, rand);
    const flames = ['#ff7b00', '#ffaa00', '#ffee55', '#ff4400'];
    for (let y = 10; y <= 13; y++) {
      for (let x = 4; x <= 11; x++) {
        put(x, y, y >= 12 ? '#ffee66' : pick(flames, rand));
      }
    }
    for (let x = 5; x <= 10; x++) {
      put(x, 6, '#cc5511');
    }
  },

  [ATLAS_TILES.REDSTONE_LAMP_OFF]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const frame = x === 0 || x === 15 || y === 0 || y === 15 || x === 7 || x === 8 || y === 7 || y === 8;
        put(x, y, frame ? '#402918' : rand() > 0.5 ? '#6e492b' : '#5e3d22');
      }
    }
  },

  [ATLAS_TILES.REDSTONE_LAMP_ON]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const outer = x === 0 || x === 15 || y === 0 || y === 15;
        const lattice = x === 7 || x === 8 || y === 7 || y === 8;
        if (outer) put(x, y, '#7a5226');
        else if (lattice) put(x, y, '#c9933c');
        else put(x, y, rand() > 0.4 ? '#fff3b0' : '#ffdc6b');
      }
    }
  },

  [ATLAS_TILES.WOOL]: (put, rand) => {
    const fleece = ['#f0ede6', '#e6e2d9', '#f7f5f0', '#dcd7cc'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        put(x, y, pick(fleece, rand));
      }
    }
  },

  [ATLAS_TILES.REDSTONE_DUST]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const inCross = (x >= 6 && x <= 9) || (y >= 6 && y <= 9);
        if (inCross) {
          put(x, y, rand() > 0.4 ? '#e62222' : '#b81414');
        }
      }
    }
  },

  [ATLAS_TILES.DOOR_TOP]: (put, rand) => {
    const wood = ['#a47441', '#946535', '#b5844d', '#865a2e'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const outer = x <= 1 || x >= 14 || y <= 1 || y >= 14;
        const bar = x === 7 || x === 8 || y === 7 || y === 8;
        const windowArea = x >= 3 && x <= 12 && y >= 3 && y <= 12;
        if (outer) {
          put(x, y, x === 0 || x === 15 || y === 0 ? '#5c3c1d' : pick(wood, rand));
        } else if (windowArea && !bar) {
          put(x, y, 'rgba(32, 46, 54, 0.28)');
        } else if (bar) {
          put(x, y, '#734b24');
        } else {
          put(x, y, pick(wood, rand));
        }
      }
    }
  },

  [ATLAS_TILES.DOOR_BOTTOM]: (put, rand) => {
    const wood = ['#a47441', '#946535', '#b5844d', '#865a2e'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const border = x <= 1 || x >= 14 || y === 0 || y >= 14;
        const inset = x >= 3 && x <= 12 && ((y >= 2 && y <= 6) || (y >= 9 && y <= 12));
        if (border) {
          put(x, y, x === 0 || x === 15 || y === 15 ? '#5c3c1d' : pick(wood, rand));
        } else if (inset) {
          const edge = x === 3 || x === 12 || y === 2 || y === 6 || y === 9 || y === 12;
          put(x, y, edge ? '#6b4622' : '#8c5e31');
        } else {
          put(x, y, pick(wood, rand));
        }
      }
    }
    // Iron door handle on the right side
    put(12, 2, '#434850');
    put(13, 2, '#9ca5b0');
    put(13, 3, '#434850');
  },

  [ATLAS_TILES.BOOKSHELF]: (put, rand) => {
    const wood = ['#b58952', '#a87c47', '#c2965c', '#996d3b'];
    const spines = ['#b8322a', '#2c6eb8', '#3c8c3a', '#c99728', '#7d3ca3', '#c95c28', '#2a8c8c'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        // Wooden top, middle, and bottom shelves
        if (y <= 1 || y === 7 || y === 8 || y >= 14) {
          put(x, y, y === 1 || y === 8 || y === 14 ? '#785229' : pick(wood, rand));
        } else {
          // Dark cabinet backing
          put(x, y, '#241911');
        }
      }
    }
    // Draw colorful vertical book spines on both shelves
    const drawShelfRow = (yStart: number, yEnd: number) => {
      let x = 0;
      while (x < 16) {
        const w = rand() > 0.45 ? 2 : 3;
        const gap = rand() > 0.82 ? 1 : 0;
        const spine = pick(spines, rand);
        const hOffset = rand() > 0.7 ? 1 : 0;
        for (let bx = x; bx < Math.min(16, x + w); bx++) {
          for (let by = yStart + hOffset; by <= yEnd; by++) {
            if (by === yStart + hOffset) {
              put(bx, by, '#e8dec5'); // Paper page top
            } else if (bx === x + w - 1 && w >= 2) {
              put(bx, by, 'rgba(0,0,0,0.22)');
              put(bx, by, spine);
            } else {
              put(bx, by, spine);
            }
          }
          // Gold bookmark band
          if (yEnd - yStart >= 4 && bx === x) {
            put(bx, yStart + 2, '#e8d084');
          }
        }
        x += w + gap;
      }
    };
    drawShelfRow(2, 6);
    drawShelfRow(9, 13);
  },

  [ATLAS_TILES.RED_WOOL]: (put, rand) => {
    const tones = ['#b82828', '#c73232', '#a32222', '#d43d3d', '#941e1e'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const weave = (x + y) % 2 === 0;
        put(x, y, weave ? pick(tones, rand) : tones[Math.floor(rand() * 3)]);
      }
    }
  },

  [ATLAS_TILES.BLACK_WOOL]: (put, rand) => {
    const tones = ['#23262c', '#1b1d22', '#2d3138', '#15171c', '#32363f'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const weave = (x + y) % 2 === 0;
        put(x, y, weave ? pick(tones, rand) : tones[Math.floor(rand() * 3)]);
      }
    }
  },

  [ATLAS_TILES.GREEN_WOOL]: (put, rand) => {
    const tones = ['#397831', '#448a3b', '#2f6628', '#4f9945', '#295923'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const weave = (x + y) % 2 === 0;
        put(x, y, weave ? pick(tones, rand) : tones[Math.floor(rand() * 3)]);
      }
    }
  },

  [ATLAS_TILES.BED_TOP_FOOT]: (put, rand) => {
    const reds = ['#c42929', '#b52424', '#d43535', '#a61f1f'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        if (x === 0 || x === 15 || y === 15) {
          put(x, y, '#8f1b1b');
        } else {
          put(x, y, pick(reds, rand));
        }
      }
    }
  },

  [ATLAS_TILES.BED_TOP_HEAD]: (put, rand) => {
    const whites = ['#f2f4f7', '#e4e8ed', '#ffffff', '#d7dce3'];
    const reds = ['#c42929', '#b52424', '#d43535'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        // White pillow on top half, crisp white blanket cuff, red blanket below
        if (y <= 10) {
          if (x <= 1 || x >= 14 || y <= 1 || y === 10) {
            put(x, y, '#cfd5de');
          } else {
            put(x, y, pick(whites, rand));
          }
        } else if (y <= 12) {
          put(x, y, pick(whites, rand));
        } else {
          put(x, y, pick(reds, rand));
        }
      }
    }
  },

  [ATLAS_TILES.BED_SIDE]: (put, rand) => {
    const wood = ['#9c6d3b', '#875c2f', '#ab7b46'];
    const reds = ['#bd2828', '#ab2222', '#cf3434'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        if (y < 9) {
          put(x, y, pick(reds, rand));
        } else if (y === 9) {
          put(x, y, '#f0f2f5');
        } else {
          put(x, y, pick(wood, rand));
        }
      }
    }
  },

  [ATLAS_TILES.CHEST_LATCH]: (put) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        if (x === 0 || x === 15 || y === 0 || y === 15) {
          put(x, y, '#595f68');
        } else if (y >= 9 && y <= 12 && x >= 6 && x <= 9) {
          put(x, y, '#26292e');
        } else {
          put(x, y, (x + y) % 3 === 0 ? '#e3e8ee' : '#c2c9d1');
        }
      }
    }
  },

  [ATLAS_TILES.LADDER]: (put, rand) => {
    const wood = ['#b8894f', '#9c6e3b', '#cfa165', '#82592c'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const isRail = x === 2 || x === 3 || x === 12 || x === 13;
        const isRung = (y === 2 || y === 3 || y === 6 || y === 7 || y === 10 || y === 11 || y === 14 || y === 15) && x >= 2 && x <= 13;
        if (isRail || isRung) {
          put(x, y, pick(wood, rand));
        }
      }
    }
  },

  [ATLAS_TILES.ICE]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const streak = (x + y === 6 || x + y === 7 || x + y === 17 || (x === 11 && y >= 2 && y <= 5));
        if (streak) {
          put(x, y, 'rgba(230, 247, 255, 0.88)');
        } else {
          const b = 235 + Math.floor(rand() * 20);
          const g = 195 + Math.floor(rand() * 22);
          put(x, y, `rgba(132, ${g}, ${b}, 0.78)`);
        }
      }
    }
  },

  [ATLAS_TILES.SOUL_SAND]: (put, rand) => {
    const souls = ['#544034', '#46342a', '#634c3e', '#3b2b22'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        put(x, y, pick(souls, rand));
      }
    }
    // Haunting recessed face hollows
    const hollows: Array<[number, number]> = [
      [3, 3], [4, 3], [3, 4], [6, 4], [7, 4], [4, 6], [5, 6], [4, 7],
      [10, 4], [11, 4], [13, 3], [14, 3], [11, 6], [12, 6], [11, 7],
      [4, 11], [5, 11], [7, 10], [8, 10], [5, 13], [6, 13], [11, 11], [12, 11],
    ];
    for (const [hx, hy] of hollows) {
      put(hx, hy, '#291e18');
    }
  },

  [ATLAS_TILES.COBWEB]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const diag = x === y || x + y === 15;
        const axis = x === 7 || y === 7;
        const ring = Math.abs(Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)) - 3.5) < 0.7 ||
          Math.abs(Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)) - 6.5) < 0.7;
        if (diag || axis || ring) {
          put(x, y, rand() > 0.35 ? 'rgba(242, 246, 250, 0.92)' : 'rgba(205, 214, 224, 0.8)');
        }
      }
    }
  },

  [ATLAS_TILES.CACTUS_TOP]: (put, rand) => {
    const greens = ['#4e8f31', '#3f7825', '#5da33d', '#33631d'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const edge = x <= 1 || x >= 14 || y <= 1 || y >= 14;
        const ridge = (x === 4 || x === 11 || y === 4 || y === 11) && !edge;
        if (edge) put(x, y, '#2b5418');
        else if (ridge) put(x, y, '#6bbd46');
        else put(x, y, pick(greens, rand));
      }
    }
    put(3, 3, '#1f3d11');
    put(12, 3, '#1f3d11');
    put(3, 12, '#1f3d11');
    put(12, 12, '#1f3d11');
  },

  [ATLAS_TILES.CACTUS_SIDE]: (put, rand) => {
    const greens = ['#47852b', '#569c36', '#386b20', '#60ab3d'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const rib = x === 3 || x === 7 || x === 11 || x === 14;
        const needle = (x === 1 || x === 5 || x === 9 || x === 13) && y % 4 === 2;
        if (needle) put(x, y, '#d8e3b8');
        else if (rib) put(x, y, '#295216');
        else put(x, y, pick(greens, rand));
      }
    }
  },

  [ATLAS_TILES.SUGAR_CANE]: (put, rand) => {
    const reeds = ['#6fc44b', '#59a637', '#80d459', '#498c2b'];
    const stalks = [2, 3, 6, 7, 10, 11, 13, 14];
    for (let y = 0; y < 16; y++) {
      for (const x of stalks) {
        const node = y % 5 === 0;
        const leaf = node && rand() > 0.45;
        put(x, y, node ? '#a5e079' : pick(reeds, rand));
        if (leaf && x + 1 < 16) put(x + 1, y, '#62b33d');
      }
    }
  },

  [ATLAS_TILES.OAK_SAPLING]: (put, rand) => {
    for (let y = 9; y < 16; y++) {
      put(7, y, '#6e4926');
      put(8, y, '#54361b');
    }
    const greens = ['#4e9632', '#61b33e', '#3c7a24', '#72c74b'];
    for (let y = 2; y <= 10; y++) {
      for (let x = 3; x <= 12; x++) {
        const dist = Math.abs(x - 7.5) + Math.abs(y - 6) * 0.9;
        if (dist <= 4.3 && rand() > 0.14) {
          put(x, y, pick(greens, rand));
        }
      }
    }
  },

  [ATLAS_TILES.BIRCH_SAPLING]: (put, rand) => {
    for (let y = 8; y < 16; y++) {
      put(7, y, y % 3 === 0 ? '#3a3d40' : '#ece9df');
      put(8, y, '#d2cfc4');
    }
    const leaves = ['#6eb84c', '#82cc5b', '#569939', '#94db6a'];
    for (let y = 2; y <= 9; y++) {
      for (let x = 4; x <= 11; x++) {
        const dist = Math.abs(x - 7.5) + Math.abs(y - 5.5);
        if (dist <= 4.0 && rand() > 0.16) {
          put(x, y, pick(leaves, rand));
        }
      }
    }
  },

  [ATLAS_TILES.TALL_GRASS]: (put, rand) => {
    const blades = ['#53a034', '#67ba44', '#418427', '#79cf52'];
    const tips = [3, 6, 4, 8, 5, 2, 7, 4, 6, 3, 5, 8, 4, 6];
    for (let i = 0; i < tips.length; i++) {
      const x = 1 + i;
      const topY = tips[i];
      for (let y = topY; y < 16; y++) {
        if (y === topY || rand() > 0.15) {
          put(x, y, y <= topY + 2 ? '#80d857' : pick(blades, rand));
        }
      }
    }
  },

  [ATLAS_TILES.POPPY]: (put) => {
    for (let y = 7; y < 16; y++) {
      put(7, y, '#3b7d26');
      put(8, y, '#4e9c35');
    }
    put(6, 11, '#4e9c35');
    put(9, 10, '#4e9c35');
    // Crimson petals
    const petals: Array<[number, number, string]> = [
      [6, 3, '#c41e1e'], [7, 3, '#e33030'], [8, 3, '#e33030'], [9, 3, '#c41e1e'],
      [5, 4, '#c41e1e'], [6, 4, '#ef4242'], [7, 4, '#241c1a'], [8, 4, '#241c1a'], [9, 4, '#ef4242'], [10, 4, '#c41e1e'],
      [5, 5, '#b81a1a'], [6, 5, '#e33030'], [7, 5, '#241c1a'], [8, 5, '#241c1a'], [9, 5, '#e33030'], [10, 5, '#b81a1a'],
      [6, 6, '#9e1515'], [7, 6, '#c41e1e'], [8, 6, '#c41e1e'], [9, 6, '#9e1515'],
    ];
    for (const [px, py, c] of petals) put(px, py, c);
  },

  [ATLAS_TILES.DANDELION]: (put) => {
    for (let y = 8; y < 16; y++) {
      put(7, y, '#3f8527');
      put(8, y, '#54a336');
    }
    put(6, 12, '#54a336');
    put(9, 11, '#54a336');
    for (let y = 3; y <= 7; y++) {
      for (let x = 5; x <= 10; x++) {
        if ((x === 5 || x === 10) && (y === 3 || y === 7)) continue;
        const inner = x >= 7 && x <= 8 && y >= 4 && y <= 6;
        put(x, y, inner ? '#f5b81d' : '#ffea42');
      }
    }
  },

  [ATLAS_TILES.STONE_BRICKS]: (put, rand) => {
    const stones = ['#7f848c', '#8e939c', '#72777e', '#999ea6'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const mortarH = y === 0 || y === 8;
        const mortarV = (y < 8 && x === 8) || (y >= 8 && x === 0);
        if (mortarH || mortarV) {
          put(x, y, '#4a4e54');
        } else if (y === 1 || y === 9) {
          put(x, y, '#a4a9b1');
        } else {
          put(x, y, pick(stones, rand));
        }
      }
    }
  },

  [ATLAS_TILES.BIRCH_PLANKS]: (put, rand) => {
    const wood = ['#dfd0a3', '#d4c494', '#e8dab0', '#c8b887'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const seamH = y % 4 === 0;
        const seamV = (Math.floor(y / 4) % 2 === 0 && x === 8) || (Math.floor(y / 4) % 2 === 1 && x === 2);
        if (seamH || seamV) {
          put(x, y, '#a49469');
        } else if (y % 4 === 1) {
          put(x, y, '#efe3bc');
        } else {
          put(x, y, pick(wood, rand));
        }
      }
    }
  },

  [ATLAS_TILES.SPRUCE_PLANKS]: (put, rand) => {
    const wood = ['#744f2f', '#664326', '#825a37', '#5a3a1f'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const seamH = y % 4 === 0;
        const seamV = (Math.floor(y / 4) % 2 === 0 && x === 8) || (Math.floor(y / 4) % 2 === 1 && x === 2);
        if (seamH || seamV) {
          put(x, y, '#3e2714');
        } else if (y % 4 === 1) {
          put(x, y, '#8f653f');
        } else {
          put(x, y, pick(wood, rand));
        }
      }
    }
  },

  [ATLAS_TILES.LANTERN]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const frame = x <= 1 || x >= 14 || y <= 2 || y >= 13;
        if (frame) {
          put(x, y, rand() > 0.4 ? '#2c3038' : '#3a404a');
        } else {
          const core = x >= 4 && x <= 11 && y >= 5 && y <= 10;
          put(x, y, core ? '#ffe47a' : '#f5a524');
        }
      }
    }
  },

  [ATLAS_TILES.LANTERN_TOP]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const center = x >= 5 && x <= 10 && y >= 5 && y <= 10;
        put(x, y, center ? '#484f5c' : rand() > 0.45 ? '#2c3038' : '#383e47');
      }
    }
  },

  [ATLAS_TILES.OBSIDIAN]: (put, rand) => {
    const base = ['#120e1d', '#191329', '#0d0917', '#211836'];
    const glint = ['#3c2863', '#533587', '#2d1e4a'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const vein = ((x * 3 + y * 5) % 11 === 0 || (x * 7 - y * 2 + 32) % 13 === 0) && rand() > 0.35;
        put(x, y, vein ? pick(glint, rand) : pick(base, rand));
      }
    }
  },

  [ATLAS_TILES.NETHERRACK]: (put, rand) => {
    const flesh = ['#6b2626', '#7a2e2c', '#591e1e', '#873632', '#4c1818'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const crack = (x * 5 + y * 3) % 13 === 0 && rand() > 0.3;
        put(x, y, crack ? '#381010' : pick(flesh, rand));
      }
    }
  },

  [ATLAS_TILES.NETHER_PORTAL]: (put, rand) => {
    const swirls = [
      'rgba(162, 52, 245, 0.88)',
      'rgba(194, 92, 255, 0.86)',
      'rgba(124, 30, 214, 0.84)',
      'rgba(222, 138, 255, 0.92)',
    ];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const dx = x - 7.5;
        const dy = y - 7.5;
        const ang = Math.atan2(dy, dx);
        const rad = Math.hypot(dx, dy);
        const band = Math.floor(rad * 1.1 + ang * 2.1 + 16) % 4;
        put(x, y, swirls[(band + (rand() > 0.7 ? 1 : 0)) % 4]);
      }
    }
  },

  [ATLAS_TILES.END_STONE]: (put, rand) => {
    const stone = ['#dfdea3', '#d5d496', '#e8e7b2', '#c7c687', '#ebeab8'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const pore = (x * 7 + y * 5) % 17 === 0 && rand() > 0.35;
        put(x, y, pore ? '#adaa6d' : pick(stone, rand));
      }
    }
  },

  [ATLAS_TILES.END_PORTAL_FRAME_TOP]: (put, rand) => {
    const teal = ['#3d7a72', '#2e635c', '#4a8d84', '#25524c'];
    const endStone = ['#dfdea3', '#d2d193', '#c7c687'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const outer = x <= 2 || x >= 13 || y <= 2 || y >= 13;
        const socket = x >= 5 && x <= 10 && y >= 5 && y <= 10;
        if (outer) {
          put(x, y, pick(teal, rand));
        } else if (socket) {
          const rim = x === 5 || x === 10 || y === 5 || y === 10;
          put(x, y, rim ? '#1c3e3a' : '#264f49');
        } else {
          put(x, y, pick(endStone, rand));
        }
      }
    }
  },

  [ATLAS_TILES.END_PORTAL_FRAME_SIDE]: (put, rand) => {
    const teal = ['#3d7a72', '#2e635c', '#4a8d84'];
    const endStone = ['#dfdea3', '#d2d193', '#c7c687'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        if (y <= 3) {
          put(x, y, pick(teal, rand));
        } else if (y === 4 && (x % 4 === 1 || x % 4 === 2)) {
          put(x, y, '#295750');
        } else if (y >= 6 && y <= 11 && x >= 4 && x <= 11 && (x === 4 || x === 11 || y === 6 || y === 11)) {
          put(x, y, '#387068');
        } else {
          put(x, y, pick(endStone, rand));
        }
      }
    }
  },

  [ATLAS_TILES.END_PORTAL]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const star = rand();
        if (star > 0.94) put(x, y, 'rgba(130, 245, 255, 0.98)');
        else if (star > 0.89) put(x, y, 'rgba(196, 130, 255, 0.95)');
        else if (star > 0.83) put(x, y, 'rgba(54, 142, 168, 0.92)');
        else put(x, y, 'rgba(6, 5, 16, 0.96)');
      }
    }
  },

  [ATLAS_TILES.DRAGON_EGG]: (put, rand) => {
    const shell = ['#0f0b14', '#181121', '#09070d', '#21162e'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const spot = (x * 5 + y * 7) % 13 === 0 && rand() > 0.35;
        put(x, y, spot ? '#c038e8' : pick(shell, rand));
      }
    }
  },

  [ATLAS_TILES.ENCHANTING_TOP]: (put, rand) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const border = x <= 1 || x >= 14 || y <= 1 || y >= 14;
        const corner = (x <= 2 || x >= 13) && (y <= 2 || y >= 13);
        const trim = x === 2 || x === 13 || y === 2 || y === 13;
        if (corner) put(x, y, '#3bf0f0');
        else if (border) put(x, y, rand() > 0.5 ? '#1b1429' : '#120d1c');
        else if (trim) put(x, y, '#f2c94c');
        else put(x, y, rand() > 0.45 ? '#a81c28' : '#8f1520');
      }
    }
  },

  [ATLAS_TILES.ENCHANTING_SIDE]: (put, rand) => {
    TILE_PAINTERS[ATLAS_TILES.OBSIDIAN](put, rand);
    for (let x = 0; x < 16; x++) {
      // Crimson cloth drape at top
      const drapeLen = x === 0 || x === 15 ? 4 : x >= 5 && x <= 10 ? 7 : 5;
      for (let y = 0; y < drapeLen; y++) {
        put(x, y, y === drapeLen - 1 ? '#f2c94c' : rand() > 0.5 ? '#a81c28' : '#8a1420');
      }
    }
    // Embedded cyan diamond corners
    put(1, 7, '#42f5f5');
    put(2, 7, '#1cb8c4');
    put(13, 7, '#1cb8c4');
    put(14, 7, '#42f5f5');
  },

  [ATLAS_TILES.FARMLAND_DRY]: (put, rand) => {
    const soil = ['#966742', '#875b39', '#a3724b', '#7a5031'];
    for (let y = 0; y < 16; y++) {
      const furrow = y % 4 === 0;
      for (let x = 0; x < 16; x++) {
        put(x, y, furrow ? '#5e3c23' : pick(soil, rand));
      }
    }
  },

  [ATLAS_TILES.FARMLAND_WET]: (put, rand) => {
    const wet = ['#4f301b', '#442816', '#5b3820', '#3a2212'];
    for (let y = 0; y < 16; y++) {
      const furrow = y % 4 === 0;
      for (let x = 0; x < 16; x++) {
        put(x, y, furrow ? '#26140a' : pick(wet, rand));
      }
    }
  },

  [ATLAS_TILES.WHEAT_0]: (put, rand) => {
    const greens = ['#4da62e', '#62c23c', '#3c8722'];
    for (const x of [2, 5, 8, 11, 13]) {
      const h = 3 + Math.floor(rand() * 3);
      for (let y = 16 - h; y < 16; y++) {
        put(x, y, pick(greens, rand));
      }
    }
  },

  [ATLAS_TILES.WHEAT_1]: (put, rand) => {
    const greens = ['#52ad30', '#69c742', '#3f8c23'];
    for (const x of [2, 4, 6, 8, 10, 12, 14]) {
      const top = 7 + Math.floor(rand() * 3);
      for (let y = top; y < 16; y++) {
        put(x, y, y === top ? '#8be05a' : pick(greens, rand));
      }
    }
  },

  [ATLAS_TILES.WHEAT_2]: (put, rand) => {
    const stalks = ['#7fb832', '#94cc3d', '#689e25'];
    const heads = ['#d9c848', '#c7b838'];
    for (const x of [1, 3, 5, 7, 9, 11, 13, 14]) {
      const top = 3 + Math.floor(rand() * 3);
      for (let y = top; y < 16; y++) {
        put(x, y, y < top + 3 ? pick(heads, rand) : pick(stalks, rand));
      }
    }
  },

  [ATLAS_TILES.WHEAT_3]: (put, rand) => {
    const gold = ['#f2c938', '#e3b324', '#ffe066', '#c99718'];
    const stem = ['#c49d2b', '#a88320'];
    for (const x of [1, 3, 5, 7, 9, 11, 13, 14]) {
      const top = 1 + Math.floor(rand() * 2);
      for (let y = top; y < 16; y++) {
        const isHead = y <= top + 6;
        put(x, y, isHead ? pick(gold, rand) : pick(stem, rand));
        if (isHead && x + 1 < 16 && y % 2 === 0) {
          put(x + 1, y, pick(gold, rand));
        }
      }
    }
  },

  [ATLAS_TILES.FIRE]: (put, rand) => {
    // Multi-tongue roaring flame tile (transparent upper sky, hot white/yellow base -> orange -> crimson tips)
    const tipHeights = [10, 8, 5, 3, 6, 9, 4, 2, 3, 6, 8, 5, 2, 4, 7, 10];
    for (let x = 0; x < 16; x++) {
      const topY = tipHeights[x] + (rand() < 0.35 ? 1 : 0);
      for (let y = topY; y < 16; y++) {
        const t = (y - topY) / Math.max(1, 15 - topY);
        if (y === topY && rand() < 0.25) continue;
        if (t < 0.22) {
          put(x, y, rand() < 0.5 ? '#ef4444' : '#f97316');
        } else if (t < 0.54) {
          put(x, y, rand() < 0.55 ? '#fb923c' : '#f97316');
        } else if (t < 0.82) {
          put(x, y, rand() < 0.6 ? '#fde047' : '#facc15');
        } else {
          put(x, y, rand() < 0.55 ? '#fffbeb' : '#fef08a');
        }
      }
    }
    // Floating embers above flame tips
    put(3, 1, '#fb923c');
    put(7, 0, '#fde047');
    put(12, 1, '#ef4444');
  },
};

export interface AtlasBundle {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  crackTextures: THREE.CanvasTexture[];
  blockIcons: Record<BlockId, string>;
  dirtBgDataUrl: string;
}

let cachedAtlasBundle: AtlasBundle | null = null;

/** Returns a module-cached procedural texture atlas & item icons for instant startup */
export function getCachedProceduralAtlas(maxAnisotropy = 4): AtlasBundle {
  if (cachedAtlasBundle) {
    cachedAtlasBundle.texture.anisotropy = Math.min(maxAnisotropy, 8);
    return cachedAtlasBundle;
  }
  cachedAtlasBundle = createProceduralAtlas(maxAnisotropy);
  return cachedAtlasBundle;
}

export function createProceduralAtlas(maxAnisotropy = 4): AtlasBundle {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_PX;
  canvas.height = ATLAS_PX;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, ATLAS_PX, ATLAS_PX);

  for (const [tileIdxStr, painter] of Object.entries(TILE_PAINTERS)) {
    const tileIdx = Number(tileIdxStr);
    const col = tileIdx % ATLAS_GRID;
    const row = Math.floor(tileIdx / ATLAS_GRID);
    const ox = col * TILE_PX;
    const oy = row * TILE_PX;
    const rand = mulberry32(9001 + tileIdx * 7919);
    painter((x, y, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(ox + x, oy + y, 1, 1);
    }, rand);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = Math.min(maxAnisotropy, 8);
  texture.needsUpdate = true;

  const crackTextures = generateCrackTextures();
  const blockIcons = generateItemIcons(canvas);
  const dirtBgDataUrl = generateDarkDirtBackground();

  return { canvas, texture, crackTextures, blockIcons, dirtBgDataUrl };
}

/** Generates 10 progressive Minecraft-style block breaking crack textures (stages 0..9) */
function generateCrackTextures(): THREE.CanvasTexture[] {
  const stages: THREE.CanvasTexture[] = [];
  // Deterministic branching crack paths radiating from center
  const branches: Array<Array<[number, number]>> = [
    [[7, 7], [8, 7], [8, 8], [7, 8]],
    [[7, 6], [6, 5], [5, 5], [4, 4], [3, 3], [2, 2], [1, 2]],
    [[9, 7], [10, 6], [11, 6], [12, 5], [13, 4], [14, 4], [15, 3]],
    [[8, 9], [9, 10], [9, 11], [10, 12], [11, 13], [12, 14], [13, 15]],
    [[6, 8], [5, 9], [4, 10], [3, 11], [2, 12], [2, 13], [1, 14]],
    [[8, 6], [9, 5], [9, 4], [10, 3], [10, 2], [11, 1], [11, 0]],
    [[6, 7], [5, 7], [4, 6], [3, 6], [2, 7], [1, 7], [0, 8]],
    [[9, 8], [10, 9], [11, 9], [12, 10], [13, 10], [14, 11], [15, 11]],
    [[7, 9], [7, 10], [6, 11], [6, 12], [5, 13], [5, 14], [4, 15]],
    [[4, 5], [4, 3], [11, 5], [12, 6], [10, 11], [11, 12], [3, 10], [2, 9]],
  ];

  for (let stage = 0; stage < 10; stage++) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 16, 16);

    const activeBranches = Math.min(branches.length, stage + 2);
    const maxLen = Math.min(7, Math.ceil((stage + 1) * 0.8));

    for (let b = 0; b < activeBranches; b++) {
      const path = branches[b];
      const len = Math.min(path.length, maxLen);
      for (let i = 0; i < len; i++) {
        const [px, py] = path[i];
        ctx.fillStyle = `rgba(12, 14, 18, ${0.55 + stage * 0.04})`;
        ctx.fillRect(px, py, 1, 1);
        if (stage >= 5 && i % 2 === 0 && px + 1 < 16) {
          ctx.fillStyle = 'rgba(20, 22, 26, 0.42)';
          ctx.fillRect(px + 1, py, 1, 1);
        }
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    stages.push(tex);
  }

  return stages;
}

function generateDarkDirtBackground(): string {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const rand = mulberry32(4242);
  const tones = ['#2c2119', '#241b14', '#33271e', '#1e1611', '#291f17'];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      ctx.fillStyle = pick(tones, rand);
      ctx.fillRect(x * 4, y * 4, 4, 4);
    }
  }
  return c.toDataURL('image/png');
}

function drawTileSlice(
  dst: CanvasRenderingContext2D,
  atlas: HTMLCanvasElement,
  tileIdx: number,
  a: number,
  b: number,
  c: number,
  d: number,
  e: number,
  f: number,
  tintOverlay?: string,
) {
  const col = tileIdx % ATLAS_GRID;
  const row = Math.floor(tileIdx / ATLAS_GRID);
  dst.save();
  dst.setTransform(a, b, c, d, e, f);
  dst.imageSmoothingEnabled = false;
  dst.drawImage(atlas, col * TILE_PX, row * TILE_PX, TILE_PX, TILE_PX, 0, 0, 16, 16);
  if (tintOverlay) {
    dst.fillStyle = tintOverlay;
    dst.fillRect(0, 0, 16, 16);
  }
  dst.restore();
}

function generateItemIcons(atlas: HTMLCanvasElement): Record<BlockId, string> {
  const icons = {} as Record<BlockId, string>;
  const c = document.createElement('canvas');
  c.width = 48;
  c.height = 48;
  const ctx = c.getContext('2d')!;

  for (const id of CREATIVE_CATALOG) {
    const def = getBlockDef(id);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, 48, 48);

    if (id === BlockId.Torch) {
      // Crisp 2D pixel Torch icon
      ctx.fillStyle = '#5c3b1c';
      ctx.fillRect(21, 18, 6, 24);
      ctx.fillStyle = '#80542a';
      ctx.fillRect(22, 19, 3, 22);
      ctx.fillStyle = '#ff8c1a';
      ctx.fillRect(19, 10, 10, 9);
      ctx.fillStyle = '#ffe052';
      ctx.fillRect(21, 11, 6, 6);
      ctx.fillStyle = '#fff9d6';
      ctx.fillRect(22, 13, 4, 3);
      ctx.strokeStyle = '#181410';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(21, 18, 6, 24);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Fire) {
      ctx.fillStyle = '#ea580c';
      ctx.fillRect(10, 22, 28, 20);
      ctx.fillRect(14, 14, 20, 14);
      ctx.fillRect(19, 8, 10, 10);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(14, 24, 20, 16);
      ctx.fillRect(18, 16, 12, 12);
      ctx.fillStyle = '#fffbeb';
      ctx.fillRect(19, 30, 10, 10);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Stick) {
      // Diagonal pixel Stick icon
      ctx.save();
      ctx.translate(24, 24);
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = '#63411f';
      ctx.fillRect(-16, -3, 32, 6);
      ctx.fillStyle = '#9c6b39';
      ctx.fillRect(-15, -2, 30, 3);
      ctx.strokeStyle = '#1a130c';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-16, -3, 32, 6);
      ctx.restore();
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Apple) {
      // Pixel Red Apple icon
      ctx.fillStyle = '#5c3c1e';
      ctx.fillRect(23, 8, 3, 6);
      ctx.fillStyle = '#4e9c35';
      ctx.fillRect(26, 9, 6, 4);
      ctx.fillStyle = '#c92a2a';
      ctx.fillRect(13, 14, 22, 22);
      ctx.fillRect(16, 12, 16, 26);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(16, 15, 14, 18);
      ctx.fillStyle = '#fca5a5';
      ctx.fillRect(18, 17, 4, 6);
      ctx.strokeStyle = '#290d0d';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(14, 14, 20, 22);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Coal) {
      ctx.fillStyle = '#1f2226';
      ctx.fillRect(13, 14, 22, 20);
      ctx.fillRect(16, 11, 16, 26);
      ctx.fillStyle = '#363b42';
      ctx.fillRect(16, 15, 12, 12);
      ctx.fillStyle = '#505761';
      ctx.fillRect(18, 16, 5, 5);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.RawIron) {
      ctx.fillStyle = '#997358';
      ctx.fillRect(12, 15, 24, 19);
      ctx.fillRect(16, 12, 16, 24);
      ctx.fillStyle = '#cfa484';
      ctx.fillRect(15, 15, 14, 13);
      ctx.fillStyle = '#edd0b7';
      ctx.fillRect(17, 16, 6, 6);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.IronIngot) {
      ctx.fillStyle = '#8b949e';
      ctx.fillRect(8, 18, 32, 14);
      ctx.fillStyle = '#d0d7de';
      ctx.fillRect(11, 15, 26, 12);
      ctx.fillStyle = '#f3f7fa';
      ctx.fillRect(14, 17, 18, 4);
      ctx.strokeStyle = '#33383e';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(9, 16, 30, 15);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Diamond) {
      ctx.fillStyle = '#14a3b5';
      ctx.beginPath();
      ctx.moveTo(24, 7);
      ctx.lineTo(39, 22);
      ctx.lineTo(24, 41);
      ctx.lineTo(9, 22);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#52f7f7';
      ctx.beginPath();
      ctx.moveTo(24, 11);
      ctx.lineTo(34, 22);
      ctx.lineTo(24, 35);
      ctx.lineTo(14, 22);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ccffff';
      ctx.fillRect(19, 16, 6, 6);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.RawPorkchop || id === BlockId.CookedPorkchop) {
      const cooked = id === BlockId.CookedPorkchop;
      ctx.fillStyle = cooked ? '#6e3d1e' : '#b85c5c';
      ctx.fillRect(10, 14, 28, 20);
      ctx.fillStyle = cooked ? '#b36b39' : '#eb9898';
      ctx.fillRect(13, 17, 22, 14);
      ctx.fillStyle = cooked ? '#d99a62' : '#f7dada';
      ctx.fillRect(15, 19, 8, 5);
      ctx.fillRect(26, 23, 6, 4);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.RedstoneDust) {
      const dots = [
        [20, 20, 8], [13, 25, 6], [28, 24, 7], [22, 13, 6], [17, 30, 6], [27, 31, 5],
      ];
      for (const [dx, dy, sz] of dots) {
        ctx.fillStyle = '#b31212';
        ctx.fillRect(dx, dy, sz, sz);
        ctx.fillStyle = '#ff3838';
        ctx.fillRect(dx + 1, dy + 1, sz - 2, sz - 2);
      }
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Lever) {
      ctx.fillStyle = '#6f747b';
      ctx.fillRect(14, 30, 20, 10);
      ctx.strokeStyle = '#24272b';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(14, 30, 20, 10);
      ctx.save();
      ctx.translate(24, 31);
      ctx.rotate(-0.42);
      ctx.fillStyle = '#7a522a';
      ctx.fillRect(-3, -22, 6, 22);
      ctx.fillStyle = '#d93829';
      ctx.fillRect(-4, -24, 8, 5);
      ctx.restore();
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.PressurePlate) {
      ctx.fillStyle = '#8a6234';
      ctx.fillRect(7, 28, 34, 10);
      ctx.fillStyle = '#c4965b';
      ctx.fillRect(9, 25, 30, 8);
      ctx.strokeStyle = '#3b2814';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(8, 25, 32, 12);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.WoodenDoor) {
      ctx.fillStyle = '#5c3c1d';
      ctx.fillRect(14, 5, 20, 38);
      ctx.fillStyle = '#a87842';
      ctx.fillRect(16, 7, 16, 34);
      // Upper lattice window panes
      ctx.fillStyle = '#384b54';
      ctx.fillRect(18, 9, 5, 6);
      ctx.fillRect(25, 9, 5, 6);
      ctx.fillRect(18, 17, 5, 5);
      ctx.fillRect(25, 17, 5, 5);
      // Lower panels + iron handle
      ctx.fillStyle = '#80572d';
      ctx.fillRect(18, 26, 12, 12);
      ctx.fillStyle = '#d0d7e0';
      ctx.fillRect(29, 23, 3, 4);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.OakStairs || id === BlockId.StoneStairs) {
      const topC = id === BlockId.OakStairs ? '#cfa366' : '#969ba3';
      const sideC = id === BlockId.OakStairs ? '#a87a43' : '#737880';
      const darkC = id === BlockId.OakStairs ? '#78532a' : '#53575e';
      // Lower full step
      ctx.fillStyle = sideC;
      ctx.fillRect(8, 25, 32, 14);
      ctx.fillStyle = topC;
      ctx.fillRect(8, 23, 32, 4);
      // Upper back step
      ctx.fillStyle = sideC;
      ctx.fillRect(22, 11, 18, 14);
      ctx.fillStyle = topC;
      ctx.fillRect(22, 9, 18, 4);
      ctx.fillStyle = darkC;
      ctx.fillRect(36, 11, 4, 28);
      ctx.strokeStyle = '#241c14';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(8, 23);
      ctx.lineTo(22, 23);
      ctx.lineTo(22, 9);
      ctx.lineTo(40, 9);
      ctx.lineTo(40, 39);
      ctx.lineTo(8, 39);
      ctx.closePath();
      ctx.stroke();
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.OakSlab || id === BlockId.CobblestoneSlab) {
      const tile = id === BlockId.OakSlab ? ATLAS_TILES.OAK_PLANKS : ATLAS_TILES.COBBLESTONE;
      drawTileSlice(ctx, atlas, tile, 1.0, 0.5, -1.0, 0.5, 24, 16);
      drawTileSlice(ctx, atlas, tile, 1.0, 0.5, 0, 0.62, 8, 24, 'rgba(0,0,0,0.14)');
      drawTileSlice(ctx, atlas, tile, 1.0, -0.5, 0, 0.62, 24, 32, 'rgba(0,0,0,0.32)');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.strokeStyle = 'rgba(15, 18, 24, 0.6)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(24, 16);
      ctx.lineTo(40, 24);
      ctx.lineTo(40, 34);
      ctx.lineTo(24, 42);
      ctx.lineTo(8, 34);
      ctx.lineTo(8, 24);
      ctx.closePath();
      ctx.stroke();
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.OakFence) {
      ctx.fillStyle = '#8c6132';
      // Horizontal rails
      ctx.fillRect(8, 16, 32, 5);
      ctx.fillRect(8, 28, 32, 5);
      // Two vertical posts
      ctx.fillStyle = '#c4965b';
      ctx.fillRect(10, 9, 8, 31);
      ctx.fillRect(30, 9, 8, 31);
      ctx.fillStyle = '#9e703b';
      ctx.fillRect(15, 9, 3, 31);
      ctx.fillRect(35, 9, 3, 31);
      ctx.strokeStyle = '#3b2612';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(10, 9, 8, 31);
      ctx.strokeRect(30, 9, 8, 31);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.GlassPane) {
      ctx.fillStyle = 'rgba(175, 224, 242, 0.42)';
      ctx.fillRect(11, 8, 26, 32);
      ctx.strokeStyle = '#9ed5ea';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(11, 8, 26, 32);
      ctx.fillStyle = 'rgba(245, 253, 255, 0.9)';
      ctx.fillRect(15, 13, 4, 8);
      ctx.fillRect(19, 11, 3, 4);
      ctx.fillRect(29, 28, 4, 5);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Ladder) {
      ctx.fillStyle = '#734b22';
      ctx.fillRect(12, 6, 6, 36);
      ctx.fillRect(30, 6, 6, 36);
      ctx.fillStyle = '#ba8a4f';
      ctx.fillRect(13, 7, 4, 34);
      ctx.fillRect(31, 7, 4, 34);
      for (const ry of [11, 19, 27, 35]) {
        ctx.fillStyle = '#855829';
        ctx.fillRect(11, ry, 26, 4);
        ctx.fillStyle = '#cfa165';
        ctx.fillRect(12, ry, 24, 2.5);
      }
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Cobweb) {
      ctx.strokeStyle = '#eef3f8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(8, 8); ctx.lineTo(40, 40);
      ctx.moveTo(40, 8); ctx.lineTo(8, 40);
      ctx.moveTo(24, 6); ctx.lineTo(24, 42);
      ctx.moveTo(6, 24); ctx.lineTo(42, 24);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(220, 230, 240, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(14, 14, 20, 20);
      ctx.strokeRect(19, 19, 10, 10);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.SugarCane) {
      ctx.fillStyle = '#4e962f';
      ctx.fillRect(13, 10, 5, 31);
      ctx.fillRect(22, 7, 5, 34);
      ctx.fillRect(31, 13, 5, 28);
      ctx.fillStyle = '#7cd156';
      ctx.fillRect(14, 11, 3, 29);
      ctx.fillRect(23, 8, 3, 32);
      ctx.fillRect(32, 14, 3, 26);
      ctx.fillStyle = '#b4eb86';
      for (const ny of [16, 25, 33]) {
        ctx.fillRect(13, ny, 5, 2);
        ctx.fillRect(22, ny - 2, 5, 2);
        ctx.fillRect(31, ny + 1, 5, 2);
      }
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.OakSapling || id === BlockId.BirchSapling) {
      const birch = id === BlockId.BirchSapling;
      ctx.fillStyle = birch ? '#e5e2d8' : '#6e4926';
      ctx.fillRect(21, 24, 6, 17);
      if (birch) {
        ctx.fillStyle = '#3a3d40';
        ctx.fillRect(21, 29, 3, 2);
        ctx.fillRect(24, 35, 3, 2);
      }
      ctx.fillStyle = birch ? '#68b347' : '#3f7d27';
      ctx.fillRect(11, 12, 26, 16);
      ctx.fillStyle = birch ? '#8ad665' : '#5db33d';
      ctx.fillRect(14, 8, 20, 16);
      ctx.fillStyle = birch ? '#a3e87d' : '#79cf52';
      ctx.fillRect(17, 10, 12, 8);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.TallGrass) {
      const blades = [
        [10, 19, '#4c9630'], [15, 13, '#62b841'], [20, 16, '#52a135'],
        [25, 10, '#72c94d'], [30, 15, '#58ab3a'], [35, 20, '#4a8f2f'],
      ] as const;
      for (const [bx, by, col] of blades) {
        ctx.fillStyle = col;
        ctx.fillRect(bx, by, 4, 41 - by);
        ctx.fillStyle = '#8ce063';
        ctx.fillRect(bx, by, 3, 4);
      }
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Poppy || id === BlockId.Dandelion) {
      const isPoppy = id === BlockId.Poppy;
      ctx.fillStyle = '#47942d';
      ctx.fillRect(22, 22, 4, 19);
      ctx.fillRect(18, 29, 4, 4);
      ctx.fillRect(26, 26, 4, 4);
      ctx.fillStyle = isPoppy ? '#d62424' : '#f7dc28';
      ctx.fillRect(14, 10, 20, 14);
      ctx.fillStyle = isPoppy ? '#f24b4b' : '#fff06b';
      ctx.fillRect(16, 12, 16, 10);
      ctx.fillStyle = isPoppy ? '#241a18' : '#e6a817';
      ctx.fillRect(21, 14, 6, 6);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Lantern) {
      // Top ring & iron frame
      ctx.strokeStyle = '#383e47';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(20, 7, 8, 6);
      ctx.fillStyle = '#2d323b';
      ctx.fillRect(15, 13, 18, 5);
      ctx.fillRect(13, 18, 22, 21);
      ctx.fillStyle = '#f5a524';
      ctx.fillRect(16, 20, 16, 15);
      ctx.fillStyle = '#ffe985';
      ctx.fillRect(19, 23, 10, 9);
      ctx.fillStyle = '#2d323b';
      ctx.fillRect(13, 36, 22, 4);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.RedBed) {
      // Classic side-angled Red Bed icon (wooden legs, red blanket, white pillow)
      ctx.fillStyle = '#734b24';
      ctx.fillRect(6, 30, 5, 9);
      ctx.fillRect(37, 30, 5, 9);
      ctx.fillStyle = '#a3713c';
      ctx.fillRect(6, 26, 36, 6);
      // Red blanket
      ctx.fillStyle = '#c42929';
      ctx.fillRect(6, 17, 25, 11);
      ctx.fillStyle = '#e03e3e';
      ctx.fillRect(8, 17, 21, 5);
      // White pillow
      ctx.fillStyle = '#e6ebf0';
      ctx.fillRect(29, 14, 13, 13);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(31, 15, 9, 6);
      ctx.strokeStyle = '#24180d';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(6, 17, 36, 14);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (
      id === BlockId.WhiteCarpet ||
      id === BlockId.RedCarpet ||
      id === BlockId.BlackCarpet ||
      id === BlockId.GreenCarpet
    ) {
      const tile = def.tiles.top;
      drawTileSlice(ctx, atlas, tile, 1.0, 0.5, -1.0, 0.5, 24, 24);
      drawTileSlice(ctx, atlas, tile, 1.0, 0.5, 0, 0.24, 8, 32, 'rgba(0,0,0,0.18)');
      drawTileSlice(ctx, atlas, tile, 1.0, -0.5, 0, 0.24, 24, 40, 'rgba(0,0,0,0.34)');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.strokeStyle = 'rgba(15, 18, 24, 0.65)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(24, 24);
      ctx.lineTo(40, 32);
      ctx.lineTo(40, 36);
      ctx.lineTo(24, 44);
      ctx.lineTo(8, 36);
      ctx.lineTo(8, 32);
      ctx.closePath();
      ctx.stroke();
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Bow) {
      // Curved wooden bow limbs & taut bowstring
      ctx.strokeStyle = '#6b421f';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(21, 25, 16, -Math.PI * 0.48, Math.PI * 0.42);
      ctx.stroke();
      ctx.strokeStyle = '#a8713c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(21, 25, 15.5, -Math.PI * 0.46, Math.PI * 0.40);
      ctx.stroke();
      ctx.strokeStyle = '#e8e4d8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(22, 9);
      ctx.lineTo(14, 24);
      ctx.lineTo(25, 40);
      ctx.stroke();
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Arrow) {
      ctx.save();
      ctx.translate(24, 24);
      ctx.rotate(-Math.PI / 4);
      // Shaft
      ctx.fillStyle = '#8b5e34';
      ctx.fillRect(-16, -1.5, 29, 3);
      // Stone/iron arrowhead
      ctx.fillStyle = '#c8d0d9';
      ctx.beginPath();
      ctx.moveTo(19, 0);
      ctx.lineTo(10, -5);
      ctx.lineTo(12, 0);
      ctx.lineTo(10, 5);
      ctx.closePath();
      ctx.fill();
      // White feather fletching
      ctx.fillStyle = '#f5f5f5';
      ctx.fillRect(-19, -5, 8, 3);
      ctx.fillRect(-19, 2, 8, 3);
      ctx.restore();
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Shield) {
      // Classic wooden kite shield with iron trim & center boss
      ctx.fillStyle = '#5c6670';
      ctx.fillRect(10, 6, 28, 34);
      ctx.fillRect(14, 40, 20, 4);
      ctx.fillStyle = '#9aa5b0';
      ctx.fillRect(11, 7, 26, 32);
      ctx.fillStyle = '#a37541';
      ctx.fillRect(14, 10, 20, 26);
      ctx.fillStyle = '#8a6032';
      ctx.fillRect(14, 18, 20, 2);
      ctx.fillRect(14, 27, 20, 2);
      // Iron center rivet & border sheen
      ctx.fillStyle = '#dce3eb';
      ctx.fillRect(21, 20, 6, 6);
      ctx.fillStyle = '#6c7782';
      ctx.fillRect(22, 21, 4, 4);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.RawBeef || id === BlockId.CookedBeef) {
      const cooked = id === BlockId.CookedBeef;
      ctx.fillStyle = cooked ? '#4a2414' : '#7a1919';
      ctx.fillRect(9, 13, 30, 22);
      ctx.fillStyle = cooked ? '#7b3f23' : '#c93434';
      ctx.fillRect(11, 15, 26, 18);
      ctx.fillStyle = cooked ? '#9a5430' : '#f0a8a8';
      ctx.fillRect(15, 19, 14, 4);
      ctx.fillRect(22, 25, 10, 3);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.RawChicken || id === BlockId.CookedChicken) {
      const cooked = id === BlockId.CookedChicken;
      ctx.fillStyle = cooked ? '#8c4b18' : '#cfa092';
      ctx.fillRect(11, 14, 22, 18);
      ctx.fillStyle = cooked ? '#c97a2f' : '#f2c7ba';
      ctx.fillRect(13, 16, 18, 14);
      // Drumstick bone
      ctx.fillStyle = '#f2ede0';
      ctx.fillRect(31, 24, 9, 5);
      ctx.fillRect(37, 22, 4, 9);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Bread) {
      ctx.fillStyle = '#7c4e1c';
      ctx.fillRect(7, 17, 34, 16);
      ctx.fillStyle = '#c98a3b';
      ctx.fillRect(9, 15, 30, 15);
      ctx.fillStyle = '#e5b163';
      ctx.fillRect(13, 17, 6, 4);
      ctx.fillRect(22, 17, 6, 4);
      ctx.fillRect(31, 17, 5, 4);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.RottenFlesh) {
      ctx.fillStyle = '#5c3c1e';
      ctx.fillRect(10, 12, 28, 24);
      ctx.fillStyle = '#8b572a';
      ctx.fillRect(12, 14, 24, 20);
      ctx.fillStyle = '#6e8c3a';
      ctx.fillRect(15, 17, 7, 6);
      ctx.fillRect(26, 24, 6, 6);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Gunpowder) {
      ctx.fillStyle = '#3c3e42';
      ctx.fillRect(12, 22, 24, 15);
      ctx.fillRect(16, 16, 16, 8);
      ctx.fillStyle = '#686b70';
      ctx.fillRect(15, 22, 18, 11);
      ctx.fillRect(19, 18, 10, 6);
      ctx.fillStyle = '#92969c';
      ctx.fillRect(20, 20, 4, 4);
      ctx.fillRect(26, 26, 4, 4);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Bone) {
      ctx.save();
      ctx.translate(24, 24);
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = '#c8c3b4';
      ctx.fillRect(-15, -3.5, 30, 7);
      ctx.fillStyle = '#f2eee2';
      ctx.fillRect(-14, -2.5, 28, 5);
      ctx.fillRect(-18, -6, 6, 5);
      ctx.fillRect(-18, 1, 6, 5);
      ctx.fillRect(12, -6, 6, 5);
      ctx.fillRect(12, 1, 6, 5);
      ctx.restore();
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.String) {
      ctx.strokeStyle = '#c8ccd2';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(12, 36);
      ctx.bezierCurveTo(10, 20, 34, 28, 36, 12);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.SpiderEye) {
      ctx.fillStyle = '#3d0c18';
      ctx.fillRect(12, 14, 24, 20);
      ctx.fillStyle = '#a81934';
      ctx.fillRect(14, 16, 20, 16);
      ctx.fillStyle = '#38c94b';
      ctx.fillRect(14, 14, 8, 6);
      ctx.fillStyle = '#ff6b86';
      ctx.fillRect(24, 20, 6, 5);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Feather) {
      ctx.save();
      ctx.translate(24, 24);
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = '#d4d8de';
      ctx.fillRect(-6, -7, 22, 14);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-4, -5, 18, 10);
      ctx.fillStyle = '#a6adb8';
      ctx.fillRect(-18, -1.5, 34, 3);
      ctx.restore();
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Leather) {
      ctx.fillStyle = '#6b381d';
      ctx.fillRect(10, 12, 28, 25);
      ctx.fillRect(8, 15, 32, 19);
      ctx.fillStyle = '#a85e34';
      ctx.fillRect(12, 14, 24, 21);
      ctx.fillStyle = '#c97b4c';
      ctx.fillRect(15, 17, 13, 12);
      ctx.fillStyle = '#e09a6c';
      ctx.fillRect(17, 19, 6, 5);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (def.armorSlot) {
      const palette =
        def.armorMaterial === 'diamond'
          ? { dark: '#117a8a', mid: '#2fd8e0', light: '#9ffafa', trim: '#0d4a54' }
          : def.armorMaterial === 'iron'
            ? { dark: '#6d7782', mid: '#bcc5cf', light: '#f0f5fa', trim: '#383f47' }
            : { dark: '#5e3119', mid: '#9c5630', light: '#c97b4d', trim: '#381b0c' };

      if (def.armorSlot === 'helmet') {
        ctx.fillStyle = palette.trim;
        ctx.fillRect(10, 11, 28, 24);
        ctx.fillStyle = palette.dark;
        ctx.fillRect(11, 12, 26, 22);
        ctx.fillStyle = palette.mid;
        ctx.fillRect(13, 14, 22, 14);
        ctx.fillRect(13, 24, 6, 9);
        ctx.fillRect(29, 24, 6, 9);
        // Clear face opening
        ctx.clearRect(19, 24, 10, 11);
        ctx.fillStyle = palette.light;
        ctx.fillRect(15, 15, 10, 5);
      } else if (def.armorSlot === 'chestplate') {
        ctx.fillStyle = palette.trim;
        ctx.fillRect(7, 10, 10, 15);
        ctx.fillRect(31, 10, 10, 15);
        ctx.fillRect(13, 10, 22, 29);
        ctx.clearRect(19, 9, 10, 6);
        ctx.fillStyle = palette.dark;
        ctx.fillRect(8, 11, 8, 13);
        ctx.fillRect(32, 11, 8, 13);
        ctx.fillRect(14, 11, 20, 27);
        ctx.clearRect(19, 10, 10, 6);
        ctx.fillStyle = palette.mid;
        ctx.fillRect(10, 13, 6, 9);
        ctx.fillRect(32, 13, 6, 9);
        ctx.fillRect(16, 17, 16, 19);
        ctx.fillStyle = palette.light;
        ctx.fillRect(18, 19, 6, 11);
      } else if (def.armorSlot === 'leggings') {
        ctx.fillStyle = palette.trim;
        ctx.fillRect(12, 9, 24, 12);
        ctx.fillRect(12, 19, 10, 20);
        ctx.fillRect(26, 19, 10, 20);
        ctx.fillStyle = palette.dark;
        ctx.fillRect(13, 10, 22, 10);
        ctx.fillRect(13, 19, 8, 19);
        ctx.fillRect(27, 19, 8, 19);
        ctx.fillStyle = palette.mid;
        ctx.fillRect(15, 12, 18, 7);
        ctx.fillRect(15, 19, 5, 17);
        ctx.fillRect(28, 19, 5, 17);
        ctx.fillStyle = palette.light;
        ctx.fillRect(16, 13, 8, 4);
      } else {
        // Boots
        ctx.fillStyle = palette.trim;
        ctx.fillRect(9, 17, 12, 21);
        ctx.fillRect(7, 30, 14, 9);
        ctx.fillRect(27, 17, 12, 21);
        ctx.fillRect(27, 30, 14, 9);
        ctx.fillStyle = palette.dark;
        ctx.fillRect(10, 18, 10, 19);
        ctx.fillRect(8, 31, 12, 7);
        ctx.fillRect(28, 18, 10, 19);
        ctx.fillRect(28, 31, 12, 7);
        ctx.fillStyle = palette.mid;
        ctx.fillRect(12, 20, 6, 14);
        ctx.fillRect(10, 32, 8, 4);
        ctx.fillRect(30, 20, 6, 14);
        ctx.fillRect(30, 32, 8, 4);
        ctx.fillStyle = palette.light;
        ctx.fillRect(13, 21, 3, 6);
        ctx.fillRect(31, 21, 3, 6);
      }

      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Shears) {
      // Crossed iron scissor blades & dark metal grips
      ctx.fillStyle = '#5c6470';
      ctx.fillRect(11, 29, 10, 10);
      ctx.fillRect(27, 29, 10, 10);
      ctx.fillStyle = '#23272e';
      ctx.fillRect(14, 32, 4, 4);
      ctx.fillRect(30, 32, 4, 4);
      // Blades
      ctx.save();
      ctx.translate(24, 23);
      ctx.rotate(-0.55);
      ctx.fillStyle = '#98a2ad';
      ctx.fillRect(-3, -17, 6, 24);
      ctx.fillStyle = '#e6edf5';
      ctx.fillRect(-1.5, -16, 2.5, 21);
      ctx.restore();
      ctx.save();
      ctx.translate(24, 23);
      ctx.rotate(0.55);
      ctx.fillStyle = '#98a2ad';
      ctx.fillRect(-3, -17, 6, 24);
      ctx.fillStyle = '#e6edf5';
      ctx.fillRect(-1, -16, 2.5, 21);
      ctx.restore();
      // Center pivot rivet
      ctx.fillStyle = '#333840';
      ctx.fillRect(22, 22, 4, 4);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.FlintAndSteel) {
      // Curved steel C-striker + dark flint shard + warm spark
      ctx.strokeStyle = '#9aa5b2';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(20, 24, 11, Math.PI * 0.4, Math.PI * 1.65);
      ctx.stroke();
      ctx.strokeStyle = '#dce4ed';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#2d3138';
      ctx.beginPath();
      ctx.moveTo(28, 16);
      ctx.lineTo(39, 24);
      ctx.lineTo(34, 37);
      ctx.lineTo(25, 31);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffbf36';
      ctx.fillRect(24, 10, 4, 4);
      ctx.fillStyle = '#fff099';
      ctx.fillRect(28, 8, 3, 3);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.EnderPearl) {
      ctx.fillStyle = '#093330';
      ctx.beginPath();
      ctx.arc(24, 24, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#126e65';
      ctx.beginPath();
      ctx.arc(24, 24, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#25b8a4';
      ctx.beginPath();
      ctx.arc(22, 22, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#99fff0';
      ctx.fillRect(17, 15, 5, 5);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.EyeOfEnder) {
      ctx.fillStyle = '#0c4536';
      ctx.beginPath();
      ctx.arc(24, 24, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#22a66f';
      ctx.beginPath();
      ctx.arc(24, 24, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7bf59b';
      ctx.beginPath();
      ctx.arc(24, 24, 7.5, 0, Math.PI * 2);
      ctx.fill();
      // Vertical slit pupil
      ctx.fillStyle = '#0a1412';
      ctx.fillRect(22, 14, 4, 20);
      ctx.fillStyle = '#e0ffeb';
      ctx.fillRect(17, 16, 4, 4);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Book) {
      ctx.fillStyle = '#4f2c14';
      ctx.fillRect(11, 8, 26, 32);
      ctx.fillStyle = '#7c4824';
      ctx.fillRect(13, 10, 22, 28);
      ctx.fillStyle = '#f2ead3';
      ctx.fillRect(15, 34, 20, 4);
      ctx.fillRect(33, 12, 3, 24);
      ctx.fillStyle = '#d4a948';
      ctx.fillRect(15, 14, 16, 3);
      ctx.fillRect(15, 21, 12, 2);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.WheatSeeds) {
      const seeds = [
        [15, 22], [22, 16], [29, 21], [19, 29], [27, 29], [23, 23],
      ];
      for (const [sx, sy] of seeds) {
        ctx.fillStyle = '#3b7d22';
        ctx.fillRect(sx, sy, 6, 5);
        ctx.fillStyle = '#75cf4a';
        ctx.fillRect(sx + 1, sy + 1, 4, 3);
      }
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Wheat || id === BlockId.WheatCrop) {
      ctx.save();
      ctx.translate(24, 24);
      ctx.rotate(-0.45);
      // Golden wheat bundle
      ctx.fillStyle = '#a8821d';
      ctx.fillRect(-14, -4, 16, 8);
      ctx.fillStyle = '#e8bf35';
      ctx.fillRect(-4, -8, 20, 16);
      ctx.fillStyle = '#ffe575';
      ctx.fillRect(0, -6, 14, 4);
      ctx.fillRect(2, 1, 13, 4);
      // Twine tie
      ctx.fillStyle = '#754c24';
      ctx.fillRect(-6, -6, 4, 12);
      ctx.restore();
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.Bucket || id === BlockId.WaterBucket || id === BlockId.LavaBucket) {
      // Metallic iron bucket
      ctx.fillStyle = '#5c646e';
      ctx.beginPath();
      ctx.moveTo(10, 15);
      ctx.lineTo(38, 15);
      ctx.lineTo(34, 40);
      ctx.lineTo(14, 40);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#aeb7c2';
      ctx.beginPath();
      ctx.moveTo(12, 17);
      ctx.lineTo(36, 17);
      ctx.lineTo(32, 38);
      ctx.lineTo(16, 38);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e4ebf2';
      ctx.fillRect(15, 20, 4, 15);
      // Rim & handle
      ctx.strokeStyle = '#7d8691';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(24, 16, 11, Math.PI, Math.PI * 2);
      ctx.stroke();
      // Contents
      if (id === BlockId.WaterBucket) {
        ctx.fillStyle = '#2989e8';
        ctx.fillRect(12, 13, 24, 7);
        ctx.fillStyle = '#78c8ff';
        ctx.fillRect(15, 14, 14, 3);
      } else if (id === BlockId.LavaBucket) {
        ctx.fillStyle = '#f24b0f';
        ctx.fillRect(12, 13, 24, 7);
        ctx.fillStyle = '#ffcf38';
        ctx.fillRect(15, 14, 14, 3);
      } else {
        ctx.fillStyle = '#383e45';
        ctx.fillRect(13, 14, 22, 4);
      }
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    if (id === BlockId.DragonEgg) {
      ctx.fillStyle = '#0c0812';
      ctx.fillRect(18, 7, 12, 6);
      ctx.fillRect(14, 13, 20, 8);
      ctx.fillRect(11, 21, 26, 14);
      ctx.fillRect(14, 35, 20, 6);
      ctx.fillStyle = '#241736';
      ctx.fillRect(16, 15, 16, 18);
      ctx.fillStyle = '#d147f5';
      ctx.fillRect(17, 18, 4, 4);
      ctx.fillRect(27, 25, 4, 4);
      ctx.fillRect(20, 31, 4, 3);
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    // Tools: Pickaxes, Axes, Swords, Shovels, Hoes (Wood / Stone / Iron)
    if (def.toolKind) {
      const headMain =
        id === BlockId.WoodPickaxe || id === BlockId.WoodSword || id === BlockId.WoodShovel || id === BlockId.WoodAxe || id === BlockId.WoodHoe
          ? '#b5884e'
          : id === BlockId.StonePickaxe || id === BlockId.StoneSword || id === BlockId.StoneShovel || id === BlockId.StoneAxe || id === BlockId.StoneHoe
            ? '#8d9299'
            : '#dce3eb';
      const headDark =
        id === BlockId.WoodPickaxe || id === BlockId.WoodSword || id === BlockId.WoodShovel || id === BlockId.WoodAxe || id === BlockId.WoodHoe
          ? '#7a562a'
          : id === BlockId.StonePickaxe || id === BlockId.StoneSword || id === BlockId.StoneShovel || id === BlockId.StoneAxe || id === BlockId.StoneHoe
            ? '#5a5f66'
            : '#8c96a1';

      ctx.save();
      ctx.translate(24, 24);
      ctx.rotate(-Math.PI / 4);
      // Wooden handle
      ctx.fillStyle = '#63411f';
      ctx.fillRect(-18, -2.5, 28, 5);
      ctx.fillStyle = '#996836';
      ctx.fillRect(-17, -1.5, 26, 2.5);

      if (def.toolKind === 'pickaxe') {
        ctx.fillStyle = headDark;
        ctx.fillRect(6, -15, 7, 30);
        ctx.fillStyle = headMain;
        ctx.fillRect(7, -13, 5, 26);
        ctx.fillRect(3, -15, 4, 5);
        ctx.fillRect(3, 10, 4, 5);
      } else if (def.toolKind === 'axe') {
        ctx.fillStyle = headDark;
        ctx.fillRect(5, -14, 10, 17);
        ctx.fillRect(2, -12, 5, 11);
        ctx.fillStyle = headMain;
        ctx.fillRect(6, -12, 8, 13);
        ctx.fillRect(3, -10, 4, 7);
      } else if (def.toolKind === 'hoe') {
        ctx.fillStyle = headDark;
        ctx.fillRect(6, -15, 7, 18);
        ctx.fillRect(2, -15, 6, 6);
        ctx.fillStyle = headMain;
        ctx.fillRect(7, -13, 5, 14);
        ctx.fillRect(3, -13, 5, 4);
      } else if (def.toolKind === 'sword') {
        // Crossguard
        ctx.fillStyle = '#5c3c1e';
        ctx.fillRect(-7, -9, 5, 18);
        // Blade
        ctx.fillStyle = headDark;
        ctx.fillRect(-2, -4.5, 22, 9);
        ctx.fillStyle = headMain;
        ctx.fillRect(-1, -3, 19, 6);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(1, -2, 14, 2);
      } else if (def.toolKind === 'shovel') {
        ctx.fillStyle = headDark;
        ctx.fillRect(6, -7, 13, 14);
        ctx.fillStyle = headMain;
        ctx.fillRect(7, -5.5, 11, 11);
      }
      ctx.restore();
      icons[id] = c.toDataURL('image/png');
      continue;
    }

    // Standard isometric 3D block thumbnail
    const leftTile = def.tiles.front ?? def.tiles.side;
    drawTileSlice(ctx, atlas, def.tiles.top, 1.0, 0.5, -1.0, 0.5, 24, 6);
    drawTileSlice(ctx, atlas, leftTile, 1.0, 0.5, 0, 1.18, 8, 14, 'rgba(0,0,0,0.14)');
    drawTileSlice(ctx, atlas, def.tiles.side, 1.0, -0.5, 0, 1.18, 24, 22, 'rgba(0,0,0,0.32)');

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = 'rgba(15, 18, 24, 0.55)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(24, 6);
    ctx.lineTo(40, 14);
    ctx.lineTo(40, 33);
    ctx.lineTo(24, 41);
    ctx.lineTo(8, 33);
    ctx.lineTo(8, 14);
    ctx.closePath();
    ctx.stroke();

    icons[id] = c.toDataURL('image/png');
  }

  return icons;
}

export function tileUvRect(tileIdx: number): { u0: number; v0: number; u1: number; v1: number } {
  const col = tileIdx % ATLAS_GRID;
  const row = Math.floor(tileIdx / ATLAS_GRID);
  const step = 1 / ATLAS_GRID;
  const pad = 0.0012;
  const u0 = col * step + pad;
  const u1 = (col + 1) * step - pad;
  const v1 = 1 - row * step - pad;
  const v0 = 1 - (row + 1) * step + pad;
  return { u0, v0, u1, v1 };
}

export function tileAtlasOriginAndSize(tileIdx: number): [number, number, number, number] {
  const col = tileIdx % ATLAS_GRID;
  const row = Math.floor(tileIdx / ATLAS_GRID);
  const step = 1 / ATLAS_GRID;
  const u0 = col * step;
  const v0 = 1 - (row + 1) * step;
  return [u0, v0, step, step];
}

export function mapBoxGeometryToBlock(geo: THREE.BoxGeometry, blockId: BlockId): void {
  const def = getBlockDef(blockId);
  const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute;
  const sideTile = def.tiles.side;
  const frontTile = def.tiles.front ?? sideTile;
  const faceTiles = [sideTile, sideTile, def.tiles.top, def.tiles.bottom, frontTile, sideTile];
  for (let f = 0; f < 6; f++) {
    const r = tileUvRect(faceTiles[f]);
    const base = f * 4;
    uvAttr.setXY(base + 0, r.u0, r.v1);
    uvAttr.setXY(base + 1, r.u1, r.v1);
    uvAttr.setXY(base + 2, r.u0, r.v0);
    uvAttr.setXY(base + 3, r.u1, r.v0);
  }
  uvAttr.needsUpdate = true;
}

