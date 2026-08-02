// Every feel/quality knob lives here. Tune freely without touching logic.
export const CONFIG = {
  render: {
    dprCap: 2,
    fogDensity: 0.0018, // FogExp2 density — bounds draw distance
    cameraFar: 3200, // just beyond the fog fade-out
    cameraFov: 55,
    exposure: 1.35, // renderer.toneMappingExposure; raise/lower overall scene brightness
    sunIntensity: 2.2, // DirectionalLight (the low sun)
    // Lowered from the pre-HDRI values (0.85 / 0.22): the environment map now supplies
    // most of the ambient fill, these two just round out the shadow side.
    hemiIntensity: 0.4,
    ambientIntensity: 0.08,
    bloom: {
      strength: 0.6, // UnrealBloomPass strength; higher = wider glow on bright pixels
      radius: 0.4, // bloom blur radius
      threshold: 0.85, // luminance floor before a pixel blooms (keeps bloom to sun/rings)
    },
  },

  aircraft: {
    // jet.glb tuning — adjust by eye once the model is in-scene. rotationOffset is
    // applied in the model's own local space to align its authored nose direction
    // with the game's forward axis (-Z); yOffset shifts it after recentering, in case
    // the model should sit slightly above/below the rig's pivot (e.g. gear height).
    scale: 1,
    // Model's authored nose points +Z; flip it to match the game's -Z forward axis.
    rotationOffset: { x: 0, y: Math.PI, z: 0 },
    yOffset: 0,
  },

  terrain: {
    size: 3600, // world units covered by one terrain patch
    segments: 160, // grid resolution of the patch — raised so ridged detail actually renders
    // Desired recenter distance; terrain.js snaps this to the nearest whole multiple of
    // the vertex spacing (size / segments) so rebuilds always sample the same world
    // lattice and distant terrain never visibly shifts. See terrain.js's STEP constant.
    step: 130,
    heightScale: 130, // vertical exaggeration — kept modest so peaks stay wider than tall
    baseHeight: -38, // shifts noise field down so parts of it sit below sea level (y=0)
    noiseScale: 0.0016, // fbm frequency
    octaves: 4, // large-scale base fbm layer
    lacunarity: 2.05,
    gain: 0.5, // base layer per-octave falloff
    shapePower: 1.15, // raise(|h|, power) — flattens valleys, sharpens peaks (kept mild to avoid needle spikes)
    ridgeSharpness: 0.7, // ridged-multifractal crest sharpening / detail concentration per octave
    ridgeOctaves: 2, // fewer octaves than the base layer — less fine high-frequency ridge detail
    ridgeGain: 0.3, // ridge layer per-octave falloff — lower than base gain, tames high-frequency spikes
    baseWeight: 1.5, // amplifies the low-frequency base layer so ridges sit on rolling mass, not a flat plain
    ridgeAmount: 0.55, // overall ridge contribution amplitude relative to the base layer
    heightSmoothing: 0.55, // blends ridge detail toward a lower-octave version of itself — rounds summits
    warpStrength: 0.8, // domain-warp displacement (in noise-space units) so ridges bend, not grid-align
    erosionAmount: 0.3, // cheap slope-based sharpening: steep ridge flanks sharpen, flats stay smooth
    // Elevation bands (world Y) driving vertex tint: shore -> grass -> rock -> snow.
    elevationShoreLow: -14,
    elevationShoreHigh: 4,
    elevationRockHigh: 90,
    elevationSnowHigh: 170,
    textureScale: 0.04, // world-space planar UV tiling; 1 tile ≈ 1/textureScale world units (~25)
    normalScale: 1.0, // strength of the PBR normal map
    tintStrength: 0.4, // 0 = pure white (texture only), 1 = full elevation-band color
    // Rock/grass texture blend (cliff faces + high peaks vs. lower gentle ground).
    rockSlopeThreshold: 0.85, // gradient magnitude above which a vertex counts as "steep" (~0.23 median, ~0.8 at p90)
    rockHeightThreshold: 90, // world Y above which a vertex counts as "high", independent of slope
    blendSoftness: 0.25, // width of the soft transition band around each threshold above (fraction)
    cliffTextureScale: 0.05, // world-space planar UV tiling for the cliff rock texture
    cliffNormalScale: 1.0, // strength of the cliff rock's normal map
  },

  flight: {
    cruiseSpeed: 62,
    boostSpeed: 108,
    boostLerp: 2.2, // speed transition rate
    yawRate: 1.15, // rad/s at full turn input
    pitchRate: 1.0, // rad/s at full pitch input
    pitchClamp: 0.6, // rad, ~34deg
    autoLevelRate: 1.6, // pitch return-to-zero rate when no input
    rollFromYaw: 0.9, // visual bank amount per unit yaw input
    rollLerp: 4.5,
    collisionMargin: 3.5, // min clearance above terrain/water before crash
    maxAltitude: 900, // above the higher of terrain/sea level
    dtClamp: 0.05,
    // Altitude-above-ground band (in world units) over which the HUD danger warning
    // ramps from 0 (safe) to 1 (critical, right above collisionMargin).
    dangerAltitude: 60,
    dangerAltitudeCritical: 15,
  },

  rings: {
    radius: 15,
    tubeRadius: 0.9,
    radialSegments: 24, // roundness across the tube; higher = smoother circle
    tubularSegments: 128, // roundness around the ring; higher = smoother circle
    clearance: 26, // min height above terrain the ring center sits at
    verticalVariation: 34,
    spacingMin: 130,
    spacingMax: 210,
    headingChangeMax: 0.5, // rad, max heading delta between consecutive rings
    bufferCount: 5,
    strayDistance: 260, // if |along| exceeds this without a crossing, discard + reseed
  },

  environment: {
    intensity: 1.0, // scene.environmentIntensity (or per-material envMapIntensity fallback)
    rotation: 0, // radians, Y-axis; rotate to align the HDRI's warm horizon with SUN_DIRECTION
  },

  autopilot: {
    // Intro-cinematic steering gains: proportional control toward the next ring's
    // position. Higher = snaps toward the target faster (twitchier); lower = wider,
    // lazier curves.
    headingGain: 1.6,
    pitchGain: 1.8,
  },

  camera: {
    offset: { x: 0, y: 6.5, z: 16 }, // up + behind, local to aircraft heading
    pitchInfluence: 0.35, // how much of aircraft pitch reaches the camera rig
    lookAhead: 24,
    positionLerp: 6.5,
    lookLerp: 8,
    bankInfluence: 0.12,
  },

  colors: {
    skyTop: 0x0c1120, // deep navy, zenith
    sunGlow: 0xffb27a,
    // Shared by the sky dome's horizon band AND the fog color, so distant terrain melts
    // into the sky with no visible seam. Never diverge these two uses.
    fogHorizon: 0x525a70,
    sunSprite: 0xffcf9e,
    water: 0x152036,
    terrainShore: 0x39435a,
    terrainGrass: 0x2f3a3c,
    terrainRock: 0x3a3742,
    terrainSnow: 0x6b7690,
    accent: 0xffb257,
  },

  water: {
    sunColor: 0xffb27a, // warm dusk glitter tint, matches the sun glow
    distortionScale: 3.5, // ripple/reflection distortion strength
    reflectionRes: 512, // reflection render-target resolution; lower if framerate drops
    flowSpeed: 0.35, // ripple animation speed
    size: 5200, // world-units span of the water plane
  },

  stars: {
    count: 400,
    minElevation: 0.15, // fraction of hemisphere above horizon, 0..1
  },

  input: {
    touchSensitivity: 1.4,
    keyboardTurnRate: 1,
    keyboardPitchRate: 1,
  },

  reducedMotion: {
    // multipliers/overrides applied when prefers-reduced-motion is set
    autoFly: false,
    autoStart: false,
    cameraBankInfluence: 0,
    motionDamping: 0.55,
  },
};
