// Every feel/quality knob lives here. Tune freely without touching logic.
export const CONFIG = {
  render: {
    dprCap: 2,
    // FogExp2 density. At this density, opacity crosses 99.9% at ~1460 world units, so it
    // must fully bury terrain.size/2 (see below) well before the mesh edge — the pairing
    // of these two values (not fogDensity alone) is what hides the patch boundary.
    fogDensity: 0.0018,
    cameraFar: 3600, // beyond terrain/water's edges and the sky dome radius (2600), so nothing clips into view
    cameraFov: 55,
    exposure: 1.35, // renderer.toneMappingExposure; raise/lower overall scene brightness
    sunIntensity: 3.4, // DirectionalLight (the low sun) — strong enough to rake real form onto the terrain
    sunLightColor: 0xffa552, // warm golden-hour amber for the DirectionalLight; kept distinct from the sun sprite/sky glow colors below
    // Lowered so the warm directional sun reads as the dominant key light instead of
    // being washed out by flat white/blue fill.
    hemiIntensity: 0.22,
    ambientIntensity: 0.04,
    bloom: {
      strength: 0.5, // UnrealBloomPass strength; higher = wider glow on bright pixels
      radius: 0.22, // bloom blur radius — kept tight so the sun stays a clean disc, not a smear
      threshold: 0.92, // luminance floor before a pixel blooms (keeps bloom to sun/rings)
    },
  },

  sun: {
    // The sun sprite: a small bright core plus a tight saturated warm halo, drawn
    // once into a canvas texture (see sky.js buildSunTexture).
    coreColor: 0xfff3df, // near-white hot core
    coreSize: 0.09, // fraction of the sprite's radius that's solid core before the halo starts
    glowColor: 0xffa64d, // saturated warm amber halo — stays this hue all the way to transparent
    glowFalloff: 0.45, // fraction of the remaining radius (after the core) where the halo has faded to ~35% alpha; lower = tighter halo
    spriteScale: 260, // world-units size of the sun sprite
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
    // glTF materials pick up scene.environment (the HDRI) automatically at envMapIntensity
    // 1 by default, which reads as an overly bright, glowy shadow side regardless of which
    // way the plane faces the sun. Dialed down so the directional sun is the dominant light
    // and the far side actually reads as shadowed.
    envMapIntensity: 0.35,
    // The jet.glb material(s) can come in shinier than intended; a low roughness/high
    // metalness combo throws sharp specular glints off the strong (3.4) directional sun
    // that blow past the bloom threshold and read as a glowing halo, not lit-vs-shadowed
    // shading. Clamped after load — see aircraft.js.
    roughnessFloor: 0.55,
    metalnessCap: 0.4,
    // Some jet.glb parts (engine nacelles) carry their own emissive material, which glows
    // at a constant brightness regardless of sun direction — capped so it reads as a subtle
    // detail instead of a bloom-triggering hotspot.
    emissiveIntensityCap: 0.15,
    // jet.glb's material is pure white (0xffffff, fully diffuse). Confirmed via a
    // bloom-disabled screenshot that the shading itself is correct (real lit/shadow
    // sides) — pure white diffuse under the strong (3.4) directional sun is just bright
    // enough to trip the bloom threshold on its own, reading as a glowing halo instead of
    // a solid jet. Scaled down instead of touching bloom globally, since bloom is also
    // what makes the sun and rings pop.
    albedoScale: 0.75,
  },

  terrain: {
    // World units covered by one terrain patch. Sized so half of this comfortably clears
    // fogDensity's ~99.9%-opaque distance (~1460 units at the current density) — the
    // mesh's far edge is always deep inside fully-opaque fog, never visible on its own.
    // Segments is unchanged from a smaller size, so this doesn't add vertices/rebuild cost.
    size: 4400,
    segments: 192, // grid resolution of the patch — raised so ridged detail actually renders; further raised for smoother distant silhouettes (STEP below re-snaps to the new vertex spacing automatically, so this can't reintroduce seam popping)
    // Desired recenter distance; terrain.js snaps this to the nearest whole multiple of
    // the vertex spacing (size / segments) so rebuilds always sample the same world
    // lattice and distant terrain never visibly shifts. See terrain.js's STEP constant.
    step: 130,
    // The heightfield rebuild (ridged multifractal + domain warp + erosion + slope
    // sampling, per vertex) is expensive enough to block a frame if done all at once when
    // the player crosses a cell boundary. Spread across frames instead: this many grid
    // rows get (re)computed per frame into an off-screen scratch buffer, which only gets
    // swapped into the live geometry once the whole grid is done — so the displayed
    // terrain never shows a half-updated, mixed-anchor state. See TerrainPatch in
    // terrain.js.
    rebuildRowsPerFrame: 16,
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
    // Outlier taming — only affects the rare spiky needles, not the mountains generally:
    maxLocalSlope: 3.2, // world-units-of-height per world-unit-of-distance (see NEEDLE_SLOPE_EPS in terrain.js); above this, a point eases toward the broad ridge-free landmass height instead of its own noise value. Set to Infinity to disable.
    peakCeiling: 190, // world Y above which height gets soft-clamped; summits below this are untouched
    peakRolloff: 40, // softness of the peak-ceiling clamp; height asymptotically approaches peakCeiling + peakRolloff and can never exceed it
    // Rim skirt: purely a MESH-render fade near the patch border (see TerrainPatch
    // _computeVertex in terrain.js) — eases the rendered vertex height toward sea level as
    // it nears the edge, so any sliver that peeks past the fog is a soft gradient down to
    // the water line instead of a hard cliff-style cutoff. Deliberately NOT applied inside
    // terrainHeight() itself, so collision and ring placement are completely unaffected —
    // what you fly through still matches the real heightfield, only the far, always-fogged
    // rim's appearance changes.
    skirtStart: 0.82, // fraction of the patch half-size where the fade begins (1.0 = the very edge)
    // Elevation bands (world Y) driving vertex tint: shore -> grass -> rock -> snow.
    elevationShoreLow: -14,
    elevationShoreHigh: 4,
    elevationRockHigh: 90,
    elevationSnowHigh: 170,
    textureScale: 0.05, // world-space planar UV tiling; 1 tile ≈ 1/textureScale world units (~20) — tightened from ~25 for crisper ground detail at low altitude without visible tiling
    normalScale: 1.0, // strength of the PBR normal map
    // Detail normal map: the same normal texture resampled at a much finer tile and
    // blended (additively, in tangent space) on top of the base normal, so close-up ground
    // gets crisp fine bumpiness that the coarse base tiling alone can't provide — cheap
    // "HD" surface detail with no extra geometry or texture assets.
    detailNormalScale: 0.6, // world-space UV tiling for the detail normal layer; ratio to textureScale sets the fine-detail repeat count
    detailNormalStrength: 0.5, // blend strength of the detail normal layer (0 = off, higher = more pronounced fine bumpiness)
    tintStrength: 0.4, // 0 = pure white (texture only), 1 = full elevation-band color
    // Rock/grass texture blend (cliff faces + high peaks vs. lower gentle ground).
    // Gradient magnitude above which a vertex counts as "steep" (~0.23 median, ~0.8 at p90).
    // Slope is measured from grid-neighbour heights (~SPACING units apart, ~23 at the
    // current size/segments) rather than a small fixed offset — cheaper (no extra
    // terrainHeight() probes; see terrain.js _computeVertexColor) but coarser, which
    // softens the extreme (p99) end of the slope distribution. This threshold is
    // retuned from 0.85 (the small-offset value) to hold the same overall rock-vs-grass
    // coverage under the coarser measure.
    rockSlopeThreshold: 0.79,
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
    maxAltitude: 900, // above the higher of terrain/sea level
    dtClamp: 0.05,
    // Altitude-above-ground band (in world units) over which the HUD danger warning
    // ramps from 0 (safe) to 1 (critical, right above collision.margin).
    dangerAltitude: 60,
    dangerAltitudeCritical: 15,
  },

  // Crash detection only (see aircraft.js Aircraft.update) — flight physics and terrain
  // generation are untouched by these. Sampled against groundHeightAsSeen() (the mesh's
  // own rendered/interpolated surface, not the raw analytic noise -- see that function's
  // comment in aircraft.js for why), at points matching the aircraft's actual footprint
  // (nose/tail/wingtips), so what you see is what you hit.
  collision: {
    margin: 2.5, // min clearance (world units) at the core (fuselage/nose) before it counts as a hit
    // Multiplies the aircraft's real measured footprint (from its bounding box) before
    // placing the nose/tail/wingtip sample points. <1 shrinks it inward from the visual
    // hull — deliberately, so a wingtip that's merely hanging over a cliff edge (visually
    // clear, no actual contact) doesn't trigger a crash. A bounding box also typically
    // extends past the visible silhouette (engine intakes, control surfaces), so this is
    // meaningfully less than 1 even for a "tight" fit. Bias toward leniency; arcade feel.
    footprintScale: 0.65,
    // How many of the 3 extremity points (tail, wingL, wingR) must be breached at once,
    // alongside the core being clear, before it still counts as a crash -- catches the
    // body genuinely plowing in sideways without any single extremity dipping enough on
    // its own.
    points: 2,
    // Extremity points (tail/wingtips) use margin * wingtipForgiveness as their own,
    // more lenient breach threshold instead of the core's margin -- <1 means an
    // extremity has to penetrate noticeably deeper than the core would before it counts,
    // so brushing near a slope with a wingtip doesn't crash on a shallow near-miss.
    wingtipForgiveness: 0.5,
  },

  // The post-impact "beat" before the game-over card appears (see FlightScene's
  // 'crashBeat' state): the aircraft is already frozen by the collision test above, but
  // camera/terrain/water keep animating at a slowed timescale for a short, skippable
  // moment so the hit has a beat to register instead of the UI snapping in the same frame.
  crash: {
    slowMoDuration: 0.25, // real-world seconds the beat lasts before the card fades in (or a click/key skips it)
    slowMoTimescale: 0.3, // dt multiplier applied to camera/terrain/water during the beat; lower = more pronounced slow-mo
  },

  rings: {
    radius: 15,
    tubeRadius: 0.9,
    radialSegments: 24, // roundness across the tube; higher = smoother circle
    tubularSegments: 128, // roundness around the ring; higher = smoother circle
    clearance: 26, // height above terrain the ring center aims for before verticalVariation is applied
    verticalVariation: 34,
    // Hard floor for a ring's final height above local ground/water, regardless of how far
    // down verticalVariation's randomness pulls it -- keeps amber rings from spawning close
    // enough to the water to visually clip it. clearance - verticalVariation can go as low
    // as -8 before this floor applies.
    minGroundClearance: 10,
    spacingMin: 130,
    spacingMax: 210,
    headingChangeMax: 0.5, // rad, max heading delta between consecutive rings
    bufferCount: 5,
    strayDistance: 260, // if |along| exceeds this without a crossing, discard + reseed
    emissiveIntensity: 1.15, // amber's self-glow; shared coreMat setup also used by redRings below
    // Shared by both ring kinds (see rings.js buildRingMesh). Kept at 0 metalness so the
    // low, strong directional sun (see CONFIG.render.sunIntensity) can't throw a sharp
    // specular highlight off the tube on top of the emissive glow -- same failure mode as
    // the aircraft's albedo/roughness tuning (see CONFIG.aircraft): a shiny surface plus
    // toneMapped:false emissive plus a strong sun stacks into a blown-out bloom halo,
    // worst when viewed backlit/facing away from the sun where the specular reflection
    // points straight at the camera.
    metalness: 0,
    roughness: 0.75,
  },

  redRings: {
    spawnChance: 0.22, // fraction of newly spawned rings that are red hazards
    color: 0xff3b3b,
    emissiveIntensity: 1.3, // slightly hotter base than amber's 1.15 so the pulse reads clearly
    tubeScale: 1.15, // red ring's tubeRadius = rings.tubeRadius * this -- a shape cue, not just color
    pulseSpeed: 4.5, // rad/s of the emissive hazard-light pulse
    pulseAmount: 0.6, // +/- swing around emissiveIntensity
  },

  specialRings: {
    spawnChance: 0.05, // fraction of newly spawned rings that are special -- much rarer than red
    // Scaled by the current multiplier on pass, like a normal ring pass (see
    // RingCourse._hitSpecialRing) -- capped at 50 so even at maxMultiplier (5x) a single
    // special ring adds at most 250, not the 750 a since-removed 150 base produced.
    bonusPoints: 50,
    grantsShield: true, // passing one absorbs the next combo break instead of resetting it
    // Reward priority: a special ring hit grants a shield (stacking up to this many) before
    // it ever pays out bonusPoints -- only once already at maxShields does a further hit
    // bank points instead. Protection comes first, score payout second.
    maxShields: 2,
    comboBonus: 2, // added to the combo streak on pass, on top of the shield
    color: 0x35e0e6, // matches CSS --accent2, the existing cyan HUD accent
    emissiveIntensity: 1.9, // hotter base than red's 1.3 so it reads as richer/shinier
    tubeScale: 1.1, // shape cue distinct from red's 1.15, not color alone
    pulseSpeed: 6.5, // faster sparkle than red's 4.5 hazard pulse
    pulseAmount: 0.5,
    scaleBreathe: 0.05, // +/- group scale pulse; visual only, never affects hit radius
  },

  combo: {
    // Points awarded per ring pass = basePoints * current multiplier. Score itself is
    // never reduced by a miss — only the streak/multiplier resets.
    basePoints: 1,
    // Streak length required to reach each multiplier tier: 2x at 2, 3x at 5, 4x at 9,
    // 5x at 14. Index i's threshold grants multiplier i+2.
    tierThresholds: [2, 5, 9, 14],
    maxMultiplier: 5,
    // Optional decay: break the combo if no ring is passed within `seconds`. Off by
    // default — this is a chill flyer, exploring shouldn't cost the player their streak.
    timeout: { enabled: false, seconds: 12 },
    // Where the combo HUD badge renders: 'score' anchors it near the score cluster
    // (default); 'reticle' centers it near the reticle for A/B comparison.
    hudPlacement: 'score',
  },

  distance: {
    unit: 'm', // base unit label for values below kmThreshold
    kmThreshold: 1000, // meters at which the HUD/format rolls over to "X.X km"
  },

  milestones: {
    ringThresholds: [10, 25, 50, 100],
    distanceThresholds: [1000, 5000, 10000], // meters: 1 km, 5 km, 10 km
  },

  environment: {
    intensity: 1.0, // scene.environmentIntensity (IBL only — the HDRI is never shown as the visible background)
    rotation: Math.PI * 0.6, // radians, Y-axis; keeps the HDRI's own baked-in sun out of alignment with SUN_DIRECTION so terrain/water IBL specular doesn't pick up a second, misaligned hotspot
  },

  autopilot: {
    // Intro-cinematic steering gains: proportional control toward the next ring's
    // position. Higher = snaps toward the target faster (twitchier); lower = wider,
    // lazier curves.
    headingGain: 1.6,
    pitchGain: 1.8,
    // Terrain/water safety override: sampled at lookaheadTime seconds ahead along the
    // current heading, not at the aircraft's own position -- reacting only once
    // already low leaves no room to pull up in time. Below minClearance world-units of
    // predicted ground clearance, the autopilot blends its pitch target toward a hard
    // climb instead of the ring, so the demo flight never visibly dives into a mountain
    // or the sea chasing a ring on the far side of one.
    // Also doubles as the bump-above-ground-trend (world units) at which the terrain
    // safety override reaches full climb urgency -- see _autopilotControl.
    minClearance: 45,
    lookaheadTime: 1.8,
    // Number of points sampled across the lookahead segment (not just its far end) for the
    // terrain-safety override -- keeps a real obstacle "in view" for as long as it's ahead
    // of the aircraft, not just the single instant the lookahead tip happens to land on it.
    lookaheadSamples: 4,
    // How far to the side of a red ring's center (as a multiple of rings.radius) the
    // autopilot aims when the immediate next ring is a hazard -- steers wide of it instead
    // of picking a farther target and flying straight through it anyway (see
    // _redAvoidancePoint in FlightScene). 2.0 clears the ring's tube with room to spare.
    redAvoidMargin: 2.0,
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
    // Shared by the sky dome's horizon band AND the fog color, so distant terrain melts
    // into the sky with no visible seam. Never diverge these two uses.
    fogHorizon: 0x525a70,
    water: 0x152036,
    terrainShore: 0x39435a,
    terrainGrass: 0x2f3a3c,
    terrainRock: 0x3a3742,
    terrainSnow: 0x6b7690,
    accent: 0xffb257,
  },

  sky: {
    // Per-pixel sunset atmosphere on the sky dome (see sky.js installSkyGlow) — layered
    // under the crisp sun sprite/disc (CONFIG.sun), not a replacement for it.
    glowColor: 0xff7a33, // deep saturated warm orange, strongest right at the sun
    glowIntensity: 0.9, // 0..~1.5, how fully the glow color replaces the base sky gradient at its peak
    glowSpread: 6, // pow() exponent on angular distance from the sun; lower = broader glow, higher = tighter
    horizonWarmColor: 0xffb27a, // amber tone that warms the horizon on the sun's side
    horizonWarmStrength: 0.6, // 0..1, how strongly the horizon warms toward horizonWarmColor on the sun's side
  },

  water: {
    sunColor: 0xffb27a, // warm dusk glitter tint, matches the sun glow
    distortionScale: 3.5, // ripple/reflection distortion strength
    reflectionRes: 512, // reflection render-target resolution; lower if framerate drops
    flowSpeed: 0.35, // ripple animation speed
    // World-units span of the water plane. Was larger than the terrain patch (3600),
    // which is exactly what produced the visible hard horizon edge: past the terrain
    // mesh's boundary, this flat sea-level plane kept going and poked out from under
    // wherever a mountain should have continued, showing as a sharp flat line. Kept
    // smaller than terrain.size (4400) so it's always the terrain's edge — deep in fully-
    // opaque fog — that's the last thing visible, never a water plane cutting across it.
    size: 4000,
  },

  stars: {
    count: 400,
    minElevation: 0.15, // fraction of hemisphere above horizon, 0..1
  },

  music: {
    // Target gain once fully faded in -- kept low so ring/crash/combo SFX (all played
    // through the separate SFX gain path in sound.js) always read clearly above it.
    volume: 0.35,
    // Gain while paused or during the post-impact crash beat.
    duckVolume: 0.08,
    fadeInDuration: 1.2, // seconds to ramp up from 0 the first time music starts
    duckDuration: 0.4, // seconds to ramp down to duckVolume on crash/pause
    restoreDuration: 0.6, // seconds to ramp back up to volume on resume
    // The source file is a full ~3min track with an intro/outro, not a designed loop --
    // this is the overlap (in seconds) between one pass ending and the next beginning,
    // so the loop point crossfades instead of hard-cutting. See SoundEngine._queueMusicLoop.
    crossfadeDuration: 2.5,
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
