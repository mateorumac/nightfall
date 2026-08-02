import * as THREE from 'three';

// Three.js keeps `#include <chunk_name>` placeholders literally in shader.vertexShader /
// shader.fragmentShader at onBeforeCompile time — the actual chunk text isn't spliced in
// until WebGLProgram resolves includes afterwards. So instead of pattern-matching against
// three's internal chunk *content* (fragile: depends on exact chunk wording/whitespace,
// which is what broke the previous attempt), we replace the stable, public `#include <...>`
// markers themselves with a full reimplementation of that chunk plus the rock blend. The
// reimplementation mirrors MeshStandardMaterial's built-in map/normal/roughness/metalness
// chunks (three 0.185, ShaderChunk/*.glsl.js) so behavior for the grass-only path is
// unchanged; only the rock mix is new.
const CHUNK_REPLACEMENTS = {
  '#include <map_fragment>': `
#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv );
	#ifdef DECODE_VIDEO_TEXTURE
		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
	#endif
	vec4 rockDiffuseColor = texture2D( rockMap, vMapUv * rockUvScale );
	sampledDiffuseColor = mix( sampledDiffuseColor, rockDiffuseColor, vColor.a );
	diffuseColor *= sampledDiffuseColor;
#endif
`,
  '#include <roughnessmap_fragment>': `
float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
	vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
	vec4 rockTexelRoughness = texture2D( rockArmMap, vRoughnessMapUv * rockUvScale );
	texelRoughness = mix( texelRoughness, rockTexelRoughness, vColor.a );
	roughnessFactor *= texelRoughness.g;
#endif
`,
  '#include <metalnessmap_fragment>': `
float metalnessFactor = metalness;
#ifdef USE_METALNESSMAP
	vec4 texelMetalness = texture2D( metalnessMap, vMetalnessMapUv );
	vec4 rockTexelMetalness = texture2D( rockArmMap, vMetalnessMapUv * rockUvScale );
	texelMetalness = mix( texelMetalness, rockTexelMetalness, vColor.a );
	metalnessFactor *= texelMetalness.b;
#endif
`,
  '#include <normal_fragment_maps>': `
#ifdef USE_NORMALMAP_OBJECTSPACE
	normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	#ifdef FLIP_SIDED
		normal = - normal;
	#endif
	#ifdef DOUBLE_SIDED
		normal = normal * faceDirection;
	#endif
	normal = normalize( normalMatrix * normal );
#elif defined( USE_NORMALMAP_TANGENTSPACE )
	vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	vec3 rockMapN = texture2D( rockNormalMap, vNormalMapUv * rockUvScale ).xyz * 2.0 - 1.0;
	#if defined( USE_PACKED_NORMALMAP )
		mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
	#endif
	mapN.xy *= normalScale;
	rockMapN.xy *= rockNormalScale;
	mapN = normalize( mix( mapN, rockMapN, vColor.a ) );
	normal = normalize( tbn * mapN );
#elif defined( USE_BUMPMAP )
	normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif
`,
};

/**
 * Rewrites the four texture-sampling include points of a MeshStandardMaterial's fragment
 * shader so each one mixes in a second ("rock") texture set by `vColor.a` — the per-vertex
 * rock/grass mask terrain.js writes into the color attribute's alpha channel. Reuses the
 * material's own vMapUv/vNormalMapUv/etc. varyings (scaled by rockUvScale) instead of a
 * second UV attribute, and vColor (already declared by three's USE_COLOR_ALPHA path) instead
 * of a new varying.
 *
 * Throws if any expected `#include` marker isn't found, so the caller can fail loudly
 * instead of silently shipping a shader missing the blend.
 */
export function installRockBlend(shader, rockUniforms) {
  Object.assign(shader.uniforms, rockUniforms);

  shader.fragmentShader =
    'uniform sampler2D rockMap;\n' +
    'uniform sampler2D rockNormalMap;\n' +
    'uniform sampler2D rockArmMap;\n' +
    'uniform float rockUvScale;\n' +
    'uniform float rockNormalScale;\n' +
    shader.fragmentShader;

  for (const [marker, replacement] of Object.entries(CHUNK_REPLACEMENTS)) {
    if (!shader.fragmentShader.includes(marker)) {
      throw new Error(`terrainRockBlend: could not locate "${marker}" to patch`);
    }
    shader.fragmentShader = shader.fragmentShader.replace(marker, replacement);
  }
}

/**
 * Builds a candidate rock-blended material and verifies it actually links on the GPU
 * before handing it back — the previous texturing attempt broke onBeforeCompile without
 * this check and the whole terrain went invisible. Compiles against a disposable throwaway
 * scene so the verification can never affect what's on screen. Returns the material on
 * success, or null (after logging) on any failure — callers must keep their existing,
 * known-good material in that case.
 */
export function buildVerifiedRockBlendMaterial({ renderer, baseMaterial, grass, rock, rockUvScale, uniforms }) {
  const material = baseMaterial.clone();
  material.map = grass.map;
  material.normalMap = grass.normalMap;
  material.roughnessMap = grass.armMap;
  material.metalnessMap = grass.armMap;
  material.normalScale = baseMaterial.normalScale.clone();

  let injectionError = null;
  material.onBeforeCompile = (shader) => {
    try {
      installRockBlend(shader, {
        rockMap: { value: rock.map },
        rockNormalMap: { value: rock.normalMap },
        rockArmMap: { value: rock.armMap },
        rockUvScale: { value: rockUvScale },
        rockNormalScale: { value: uniforms.rockNormalScale },
      });
    } catch (err) {
      injectionError = err;
    }
  };

  // Compile against a throwaway scene/camera so this can never touch the real frame
  // buffer or the visible scene graph.
  const probeGeometry = new THREE.PlaneGeometry(1, 1, 1, 1);
  probeGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(4 * 4).fill(1), 4));
  const probeMesh = new THREE.Mesh(probeGeometry, material);
  const probeScene = new THREE.Scene();
  probeScene.add(probeMesh);
  const probeCamera = new THREE.PerspectiveCamera();

  let shaderError = false;
  const prevOnShaderError = renderer.debug.onShaderError;
  renderer.debug.onShaderError = (gl, program, glVertexShader, glFragmentShader) => {
    shaderError = true;
    if (typeof prevOnShaderError === 'function') prevOnShaderError(gl, program, glVertexShader, glFragmentShader);
  };

  try {
    renderer.compile(probeScene, probeCamera);
  } catch (err) {
    shaderError = true;
    injectionError = injectionError || err;
  } finally {
    renderer.debug.onShaderError = prevOnShaderError;
    probeGeometry.dispose();
  }

  if (injectionError || shaderError) {
    console.error(
      'Terrain rock-blend shader failed to compile; keeping the single-texture grass material.',
      injectionError || 'GPU shader link failure'
    );
    material.dispose();
    return null;
  }

  return material;
}
