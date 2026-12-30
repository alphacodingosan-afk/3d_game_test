import * as THREE from 'three';

/**
 * High-quality 4-layer GLSL + Particle fountain water system tailored to
 * asset/custom/medieval_fountain.glb:
 *   1) Rippling translucent water surfaces (Main Basin y=0.86, Tier 1 y=2.43, Tier 2 y=3.41)
 *      with Fresnel sky reflection, sun specular sparkles, concentric ripples & animated foam.
 *   2) Parabolic water arcs emerging from all 4 mid bronze spouts + 4 top bronze spouts + crown plume.
 *   3) Shimmering overflow waterfall curtains pouring from Tier 2 -> Tier 1 -> Main Basin.
 *   4) 360-particle soft splash droplets & fine mist spray with parabolic physics.
 */
export function createFountainWater() {
  const group = new THREE.Group();
  group.name = 'FountainWaterSystem';

  const shaderMaterials = [];

  // ===========================================================================
  // LAYER 1: CUSTOM GLSL RIPPLING WATER SURFACE (BASIN + 2 BOWLS)
  // ===========================================================================
  const createWaterSurface = (radius, yPos, innerHoleRadius, ringImpactRadius, hasSpoutImpacts) => {
    const geo = new THREE.RingGeometry(innerHoleRadius, radius, 48, 12);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uRadius: { value: radius },
        uInnerRadius: { value: innerHoleRadius },
        uImpactRadius: { value: ringImpactRadius },
        uHasSpouts: { value: hasSpoutImpacts ? 1.0 : 0.0 },
        uSunDir: { value: new THREE.Vector3(0.55, 0.78, 0.42).normalize() },
        uDeepColor: { value: new THREE.Color(0x0c6e8c) },
        uShallowColor: { value: new THREE.Color(0x38c2d8) },
        uSkyColor: { value: new THREE.Color(0xdbeeff) },
      },
      vertexShader: `
        uniform float uTime;
        uniform float uImpactRadius;
        varying vec3 vLocalPos;
        varying vec3 vWorldPos;
        varying float vDist;

        void main() {
          vec3 p = position;
          float r = length(p.xz);
          vDist = r;

          // Subtle physical wave height & concentric ripple around waterfall impact ring
          float wave1 = sin(p.x * 5.2 + uTime * 2.8) * cos(p.z * 4.7 - uTime * 2.3) * 0.012;
          float ringRipple = sin((r - uImpactRadius) * 26.0 - uTime * 7.5) * exp(-abs(r - uImpactRadius) * 2.6) * 0.014;
          p.y += wave1 + ringRipple;

          vLocalPos = p;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uRadius;
        uniform float uInnerRadius;
        uniform float uImpactRadius;
        uniform float uHasSpouts;
        uniform vec3 uSunDir;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSkyColor;

        varying vec3 vLocalPos;
        varying vec3 vWorldPos;
        varying float vDist;

        // Smooth value noise for organic water ripples & lacy foam
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 3; i++) {
            v += a * vnoise(p);
            p = p * 2.05 + vec2(1.7, 9.2);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 xz = vLocalPos.xz;
          float r = length(xz);

          // Dual scrolling ripple layers for sparkling surface normals
          vec2 uv1 = xz * 2.6 + vec2(uTime * 0.42, uTime * 0.28);
          vec2 uv2 = xz * 4.1 - vec2(uTime * 0.34, -uTime * 0.48);
          float n1 = fbm(uv1);
          float n2 = fbm(uv2);

          // Concentric wave slope from waterfall curtain ring
          float ringDist = r - uImpactRadius;
          float ringWave = sin(ringDist * 28.0 - uTime * 8.0) * exp(-abs(ringDist) * 2.4);

          // 4 Mid-spout splash concentric ripples at (r=1.74, angles 0, 90, 180, 270)
          float spoutFoam = 0.0;
          float spoutRipple = 0.0;
          if (uHasSpouts > 0.5) {
            for (int k = 0; k < 4; k++) {
              float a = float(k) * 1.5707963;
              vec2 sp = vec2(cos(a), sin(a)) * 1.72;
              float sd = length(xz - sp);
              spoutRipple += sin(sd * 32.0 - uTime * 10.5) * exp(-sd * 3.8);
              spoutFoam += smoothstep(0.36, 0.04, sd) * (0.65 + 0.35 * sin(uTime * 9.0 + sd * 18.0));
            }
          }

          // Compute analytic perturbed surface normal
          vec2 radialDir = r > 0.001 ? xz / r : vec2(1.0, 0.0);
          float nx = (n1 - 0.5) * 0.34 + (n2 - 0.5) * 0.24 + radialDir.x * (ringWave * 0.22 + spoutRipple * 0.14);
          float nz = (n2 - 0.5) * 0.34 - (n1 - 0.5) * 0.24 + radialDir.y * (ringWave * 0.22 + spoutRipple * 0.14);
          vec3 N = normalize(vec3(nx, 1.0, nz));
          vec3 V = normalize(cameraPosition - vWorldPos);

          // Fresnel sky reflection
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
          fresnel = clamp(fresnel * 0.85 + 0.10, 0.0, 0.92);

          // Crisp sunlit specular glints dancing on ripples
          vec3 H = normalize(uSunDir + V);
          float spec = pow(max(dot(N, H), 0.0), 96.0) * 1.45;
          float shimmer = pow(max(dot(N, H), 0.0), 20.0) * 0.25;

          // Depth color gradient (clear bright aqua near rims -> deeper turquoise in basin middle)
          float edgeNorm = smoothstep(uRadius, uRadius - 0.55, r) * smoothstep(uInnerRadius, uInnerRadius + 0.35, r);
          vec3 waterCol = mix(uShallowColor, uDeepColor, edgeNorm * 0.72);
          // Subtle caustics brightening on water body
          float caustic = smoothstep(0.56, 0.82, n1 * 0.6 + n2 * 0.6);
          waterCol += vec3(0.14, 0.28, 0.30) * caustic;

          // Mix sky reflection & sun sparkles
          vec3 col = mix(waterCol, uSkyColor, fresnel * 0.68);
          col += vec3(1.0, 0.97, 0.88) * (spec + shimmer);

          // Frothy white foam at waterfall impact ring, basin edges & spout splash zones
          float foamNoise = fbm(xz * 5.2 + vec2(uTime * 0.7, -uTime * 0.5));
          float ringFoam = exp(-pow(ringDist * 4.6, 2.0)) * smoothstep(0.30, 0.72, foamNoise + 0.28);
          float rimFoam = smoothstep(uRadius - 0.16, uRadius, r) * smoothstep(0.38, 0.75, foamNoise + 0.2) * 0.55;
          float innerFoam = smoothstep(uInnerRadius + 0.14, uInnerRadius, r) * smoothstep(0.38, 0.75, foamNoise + 0.2) * 0.55;
          float totalFoam = clamp(ringFoam * 0.88 + spoutFoam * 0.85 + rimFoam + innerFoam, 0.0, 0.95);

          col = mix(col, vec3(0.95, 0.99, 1.0), totalFoam);

          // Translucent water lets carved wet stone floor show through underneath!
          float alpha = clamp(0.64 + fresnel * 0.28 + totalFoam * 0.32 + spec * 0.2, 0.58, 0.96);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    shaderMaterials.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = yPos;
    group.add(mesh);
    return mesh;
  };

  // Main Basin water (y = 0.86), Tier 1 Bowl water (y = 2.43), Tier 2 Bowl water (y = 3.41)
  createWaterSurface(2.43, 0.86, 0.58, 1.62, true);
  createWaterSurface(1.20, 2.43, 0.28, 0.92, false);
  createWaterSurface(0.60, 3.41, 0.16, 0.42, false);

  // ===========================================================================
  // LAYER 2: PARABOLIC FLOWING WATER ARCS (4 MID SPOUTS + 4 TOP SPOUTS + CROWN)
  // ===========================================================================
  const streamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        // Fast scrolling water streaks along tube length (vUv.x: 0=nozzle -> 1=landing)
        float flow1 = vnoise(vec2(vUv.x * 9.0 - uTime * 5.2, vUv.y * 5.0));
        float flow2 = vnoise(vec2(vUv.x * 16.0 - uTime * 7.8, vUv.y * 8.0 + 3.1));
        float streak = smoothstep(0.22, 0.82, flow1 * 0.65 + flow2 * 0.45);

        vec3 N = normalize(vNormal);
        vec3 V = normalize(vViewPos);
        float rim = pow(1.0 - abs(dot(N, V)), 1.6);

        vec3 baseCol = mix(vec3(0.58, 0.90, 0.98), vec3(0.97, 0.99, 1.0), streak * 0.72 + rim * 0.45);
        // Slightly denser near nozzle, airy foamy breakup near impact
        float endFade = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
        float alpha = (0.48 + streak * 0.42 + rim * 0.25) * endFade;
        gl_FragColor = vec4(baseCol, clamp(alpha, 0.0, 0.92));
      }
    `,
  });
  shaderMaterials.push(streamMat);

  const addParabolicArc = (r0, y0, r1, y1, apexBoost, angle, radiusStart, radiusEnd) => {
    const pts = [];
    const steps = 14;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const r = THREE.MathUtils.lerp(r0, r1, t);
      const y = THREE.MathUtils.lerp(y0, y1, t) + Math.sin(t * Math.PI) * apexBoost;
      pts.push(new THREE.Vector3(cosA * r, y, sinA * r));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.TubeGeometry(curve, 20, 1.0, 8, false);
    // Taper radius slightly thicker as water spreads in mid-air
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    const tmpC = new THREE.Vector3();
    const tmpV = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const t = uv.getX(i);
      curve.getPointAt(THREE.MathUtils.clamp(t, 0, 1), tmpC);
      tmpV.fromBufferAttribute(pos, i).sub(tmpC);
      const rad = THREE.MathUtils.lerp(radiusStart, radiusEnd, t);
      tmpV.multiplyScalar(rad).add(tmpC);
      pos.setXYZ(i, tmpV.x, tmpV.y, tmpV.z);
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, streamMat);
    group.add(mesh);
  };

  // 4 Mid Bronze Spout Arcs -> Main Basin (exact spout coordinates!)
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2;
    addParabolicArc(0.62, 1.59, 1.72, 0.84, 0.28, ang, 0.036, 0.068);
  }
  // 4 Top Bronze Spout Arcs -> Tier 2 Bowl
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
    addParabolicArc(0.34, 3.66, 0.50, 3.39, 0.14, ang, 0.022, 0.042);
  }
  // 4 Delicate Crown Plume Jets rising out of the very top finial (y=3.96 -> 4.46 -> Tier 2)
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2;
    addParabolicArc(0.03, 3.98, 0.36, 3.41, 0.58, ang, 0.020, 0.046);
  }

  // ===========================================================================
  // LAYER 3: OVERFLOW WATERFALL CURTAINS (TIER 2 -> TIER 1 -> MAIN BASIN)
  // ===========================================================================
  const curtainMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec3 p = position;
        // Subtle organic shimmer wobble along falling curtain
        float angle = atan(p.z, p.x);
        float sway = sin(angle * 8.0 + uTime * 4.5 - vUv.y * 9.0) * 0.012 * (1.0 - vUv.y);
        p.xz += normalize(p.xz + vec2(0.0001)) * sway;

        vNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        // Vertical pouring veil: vUv.y = 1 at bowl lip, 0 at splash landing
        float s1 = vnoise(vec2(vUv.x * 26.0, vUv.y * 4.2 + uTime * 3.4));
        float s2 = vnoise(vec2(vUv.x * 42.0 + 4.3, vUv.y * 7.5 + uTime * 5.1));
        // Distinct cascading rivulets around the scalloped bowl lip
        float rivulets = 0.55 + 0.45 * sin(vUv.x * 6.2831853 * 12.0);
        float waterMask = smoothstep(0.24, 0.78, s1 * 0.6 + s2 * 0.45) * rivulets;

        vec3 N = normalize(vNormal);
        vec3 V = normalize(vViewPos);
        float rim = pow(1.0 - abs(dot(N, V)), 1.5);

        // Bright white foam lip at top & splash mist at bottom
        float topLip = smoothstep(0.86, 1.0, vUv.y);
        float botSplash = smoothstep(0.18, 0.0, vUv.y);
        vec3 col = mix(vec3(0.62, 0.92, 0.99), vec3(0.96, 0.99, 1.0), waterMask * 0.7 + topLip * 0.5 + botSplash * 0.6 + rim * 0.35);

        float edgeFade = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
        float alpha = (0.14 + waterMask * 0.52 + topLip * 0.22 + rim * 0.22) * edgeFade;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.78));
      }
    `,
  });
  shaderMaterials.push(curtainMat);

  const addWaterfallCurtain = (rTop, yTop, rBot, yBot) => {
    const profile = [];
    const segsY = 12;
    for (let i = 0; i <= segsY; i++) {
      const t = i / segsY; // 0 = bottom, 1 = top lip
      // Parabolic outward spill trajectory
      const fall = 1.0 - t;
      const r = rTop + (rBot - rTop) * Math.sqrt(fall);
      const y = yTop - (yTop - yBot) * (fall * fall * 0.78 + fall * 0.22);
      profile.push(new THREE.Vector2(r, y));
    }
    const geo = new THREE.LatheGeometry(profile, 36);
    const mesh = new THREE.Mesh(geo, curtainMat);
    group.add(mesh);
  };

  // Tier 2 bowl lip (r=0.73, y=3.47) -> Tier 1 bowl water (r=0.92, y=2.42)
  addWaterfallCurtain(0.73, 3.47, 0.92, 2.42);
  // Tier 1 bowl lip (r=1.39, y=2.49) -> Main Basin water (r=1.62, y=0.85)
  addWaterfallCurtain(1.39, 2.49, 1.62, 0.85);

  // ===========================================================================
  // LAYER 4: 360-PARTICLE LIVE SPLASH DROPLETS & FINE MIST SPRAY
  // ===========================================================================
  const PARTICLE_COUNT = 360;
  const positions = new Float32Array(PARTICLE_COUNT * 3);
  const sizes = new Float32Array(PARTICLE_COUNT);
  const alphas = new Float32Array(PARTICLE_COUNT);

  const particles = [];
  const spawnParticle = (p, randomizeAge = false) => {
    const roll = Math.random();
    if (roll < 0.45) {
      // Lower waterfall splash ring in Main Basin (r=1.62, y=0.86)
      const a = Math.random() * Math.PI * 2;
      const r = 1.62 + (Math.random() - 0.5) * 0.22;
      p.ox = Math.cos(a) * r;
      p.oy = 0.88;
      p.oz = Math.sin(a) * r;
      const outSpd = 0.25 + Math.random() * 0.55;
      p.vx = Math.cos(a) * outSpd + (Math.random() - 0.5) * 0.25;
      p.vy = 0.85 + Math.random() * 1.15;
      p.vz = Math.sin(a) * outSpd + (Math.random() - 0.5) * 0.25;
      p.baseSize = 10 + Math.random() * 16;
      p.life = 0.45 + Math.random() * 0.45;
      p.gravity = 4.2;
    } else if (roll < 0.72) {
      // 4 Mid bronze spout landing splash bursts (r=1.72, y=0.86)
      const k = Math.floor(Math.random() * 4);
      const a = (k / 4) * Math.PI * 2;
      p.ox = Math.cos(a) * 1.72 + (Math.random() - 0.5) * 0.16;
      p.oy = 0.88;
      p.oz = Math.sin(a) * 1.72 + (Math.random() - 0.5) * 0.16;
      const sa = Math.random() * Math.PI * 2;
      const spd = 0.2 + Math.random() * 0.65;
      p.vx = Math.cos(sa) * spd;
      p.vy = 1.0 + Math.random() * 1.3;
      p.vz = Math.sin(sa) * spd;
      p.baseSize = 11 + Math.random() * 14;
      p.life = 0.42 + Math.random() * 0.40;
      p.gravity = 4.6;
    } else if (roll < 0.88) {
      // Tier 1 Bowl splash ring (r=0.92, y=2.43)
      const a = Math.random() * Math.PI * 2;
      const r = 0.92 + (Math.random() - 0.5) * 0.15;
      p.ox = Math.cos(a) * r;
      p.oy = 2.45;
      p.oz = Math.sin(a) * r;
      p.vx = Math.cos(a) * (0.2 + Math.random() * 0.35);
      p.vy = 0.65 + Math.random() * 0.85;
      p.vz = Math.sin(a) * (0.2 + Math.random() * 0.35);
      p.baseSize = 9 + Math.random() * 12;
      p.life = 0.35 + Math.random() * 0.35;
      p.gravity = 4.2;
    } else {
      // Top Crown Plume sparkling mist spray (y=4.0 -> 4.6)
      const a = Math.random() * Math.PI * 2;
      p.ox = (Math.random() - 0.5) * 0.08;
      p.oy = 4.00;
      p.oz = (Math.random() - 0.5) * 0.08;
      const spd = 0.22 + Math.random() * 0.42;
      p.vx = Math.cos(a) * spd;
      p.vy = 1.65 + Math.random() * 0.95;
      p.vz = Math.sin(a) * spd;
      p.baseSize = 10 + Math.random() * 14;
      p.life = 0.55 + Math.random() * 0.35;
      p.gravity = 4.8;
    }
    p.age = randomizeAge ? Math.random() * p.life : 0;
  };

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const p = {};
    spawnParticle(p, true);
    particles.push(p);
  }

  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  pGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  pGeo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));

  const pMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    vertexShader: `
      attribute float aSize;
      attribute float aAlpha;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (28.0 / max(1.0, -mv.z));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float d = length(c);
        if (d > 0.5) discard;
        // Soft misty droplet glow
        float soft = pow(1.0 - d * 2.0, 1.8);
        vec3 col = mix(vec3(0.78, 0.95, 1.0), vec3(1.0), soft);
        gl_FragColor = vec4(col, soft * vAlpha);
      }
    `,
  });

  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  group.add(points);

  let lastT = 0;
  const update = (elapsed) => {
    const dt = Math.min(0.05, Math.max(0.001, elapsed - lastT));
    lastT = elapsed;

    for (let i = 0; i < shaderMaterials.length; i++) {
      shaderMaterials[i].uniforms.uTime.value = elapsed;
    }

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        spawnParticle(p, false);
      }
      const t = p.age;
      const frac = t / p.life;
      positions[i * 3] = p.ox + p.vx * t;
      positions[i * 3 + 1] = Math.max(0.84, p.oy + p.vy * t - 0.5 * p.gravity * t * t);
      positions[i * 3 + 2] = p.oz + p.vz * t;

      // Expand into fine mist as droplet arcs & fades softly
      sizes[i] = p.baseSize * (0.65 + frac * 0.95);
      alphas[i] = Math.sin(frac * Math.PI) * 0.72;
    }

    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.aSize.needsUpdate = true;
    pGeo.attributes.aAlpha.needsUpdate = true;
  };

  return { group, update };
}
