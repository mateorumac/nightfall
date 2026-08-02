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

async function loadSet(loader, files) {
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
  }

  return { map, normalMap, armMap };
}

/**
 * Loads both terrain PBR texture sets (grass + cliff rock) asynchronously. Resolves only
 * if every texture in both sets succeeds — a partial set would leave a material in an
 * undefined state, so callers should keep the terrain's current shading on rejection.
 */
export async function loadTerrainTextures() {
  const loader = new THREE.TextureLoader();
  const [grass, rock] = await Promise.all([
    loadSet(loader, FILE_SETS.grass),
    loadSet(loader, FILE_SETS.rock),
  ]);
  return { grass, rock };
}
