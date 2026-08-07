import * as THREE from 'three';

const FILE_SETS = {
  grass: {
    map: 'rocky_terrain_02_diff_2k.jpg',
    normalMap: 'rocky_terrain_02_nor_gl_2k.jpg',
    armMap: 'rocky_terrain_02_arm_2k.jpg',
  },
  rock: {
    map: 'marble_cliff_05_diff_2k.jpg',
    normalMap: 'marble_cliff_05_nor_gl_2k.jpg',
    armMap: 'marble_cliff_05_arm_2k.jpg',
  },
};

function loadOne(loader, file) {
  const url = `${import.meta.env.BASE_URL}textures/${file}`;
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, () => reject(new Error(`Failed to load texture: ${url}`)));
  });
}

async function loadSet(loader, files, anisotropy) {
  const [map, normalMap, armMap] = await Promise.all([
    loadOne(loader, files.map),
    loadOne(loader, files.normalMap),
    loadOne(loader, files.armMap),
  ]);

  map.colorSpace = THREE.SRGBColorSpace;
  normalMap.colorSpace = THREE.NoColorSpace;
  armMap.colorSpace = THREE.NoColorSpace;

  for (const tex of [map, normalMap, armMap]) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    // Mipmapping is already on by default (THREE.Texture's default min filter is
    // LinearMipmapLinearFilter); anisotropic filtering is what actually sharpens these at
    // the grazing viewing angles the ground is seen at from low altitude — without it,
    // the driver picks a blurrier mip than necessary at oblique angles.
    tex.anisotropy = anisotropy;
  }

  return { map, normalMap, armMap };
}

/**
 * Loads both terrain PBR texture sets (grass + cliff rock) asynchronously. Resolves only
 * if every texture in both sets succeeds — a partial set would leave a material in an
 * undefined state, so callers should keep the terrain's current shading on rejection.
 */
// Capped rather than using the driver's max (often 16 on desktop GPUs): each terrain
// pixel already does 9 texture fetches (see terrainRockBlend.js), and anisotropic
// filtering multiplies the cost of every one of them at the oblique viewing angles low
// flight produces — worst exactly when looking down at nearby ground, which is also when
// the most terrain is on screen at once. 4 is a standard "good enough" filtering level;
// visually very close to 16 at this texture scale, but a fraction of the bandwidth.
const MAX_ANISOTROPY = 4;

export async function loadTerrainTextures(renderer) {
  const loader = new THREE.TextureLoader();
  const anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), MAX_ANISOTROPY);
  const [grass, rock] = await Promise.all([
    loadSet(loader, FILE_SETS.grass, anisotropy),
    loadSet(loader, FILE_SETS.rock, anisotropy),
  ]);
  return { grass, rock };
}
