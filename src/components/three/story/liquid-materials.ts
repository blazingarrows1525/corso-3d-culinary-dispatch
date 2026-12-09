import * as THREE from "three";

export const MAX_RIPPLES = 8;

/**
 * Shared height field used by the liquid surface (vertex + fragment).
 * Ambient sum-of-sines waves scaled by uAgitation, plus up to 8 expanding
 * ripple rings (x, z, startTime, strength) that decay exponentially.
 */
const HEIGHT_FN = /* glsl */ `
  uniform float uTime;
  uniform float uAgitation;
  uniform vec4 uRipples[${MAX_RIPPLES}];

  float liquidHeight(vec2 p) {
    float h = 0.0;
    h += sin(p.x * 7.0 + uTime * 1.6) * 0.0045;
    h += sin(p.y * 9.0 - uTime * 1.3) * 0.0035;
    h += sin((p.x + p.y) * 13.0 + uTime * 2.1) * 0.002;
    h *= uAgitation;
    for (int i = 0; i < ${MAX_RIPPLES}; i++) {
      vec4 r = uRipples[i];
      if (r.w <= 0.0) continue;
      float age = uTime - r.z;
      if (age < 0.0 || age > 3.2) continue;
      float d = distance(p, r.xy);
      float front = age * 0.42;
      float ring = exp(-pow((d - front) * 22.0, 2.0));
      float decay = exp(-age * 1.35) * r.w;
      h += sin((d - front) * 60.0) * ring * decay * 0.018;
    }
    return h;
  }
`;

export function createLiquidSurfaceMaterial(): THREE.ShaderMaterial {
  const ripples: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_RIPPLES; i += 1) ripples.push(new THREE.Vector4(0, 0, -100, 0));

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uAgitation: { value: 1 },
      uRipples: { value: ripples },
      uDeep: { value: new THREE.Color("#5a2a0c") },
      uShallow: { value: new THREE.Color("#e9a24e") },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
      uSunColor: { value: new THREE.Color("#ffe2b8") },
      uSkyColor: { value: new THREE.Color("#7a8fb8") },
      uHeat: { value: 0.4 },
      uRadius: { value: 0.5 },
    },
    vertexShader: /* glsl */ `
      ${HEIGHT_FN}
      varying vec2 vLocal;
      varying vec3 vWorld;
      void main() {
        vec3 pos = position;
        vLocal = pos.xy;
        // Circle lies in local XY; rotated to XZ by the mesh transform.
        pos.z += liquidHeight(pos.xy);
        vec4 world = modelMatrix * vec4(pos, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      ${HEIGHT_FN}
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      uniform float uHeat;
      uniform float uRadius;
      varying vec2 vLocal;
      varying vec3 vWorld;

      void main() {
        float e = 0.004;
        float hx = liquidHeight(vLocal + vec2(e, 0.0)) - liquidHeight(vLocal - vec2(e, 0.0));
        float hy = liquidHeight(vLocal + vec2(0.0, e)) - liquidHeight(vLocal - vec2(0.0, e));
        // Local (x, y, z-up) normal, then mapped to world (x, z, -y) by -90deg X rotation.
        vec3 nLocal = normalize(vec3(-hx / (2.0 * e), -hy / (2.0 * e), 1.0));
        vec3 n = normalize(vec3(nLocal.x, nLocal.z, -nLocal.y));

        vec3 v = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
        float r = length(vLocal) / uRadius;

        // Thicker liquid toward the centre reads deeper; meniscus brightens the rim.
        vec3 body = mix(uShallow, uDeep, smoothstep(0.0, 1.0, 1.0 - r * 0.8));
        vec3 h = normalize(uSunDir + v);
        float spec = pow(max(dot(n, h), 0.0), 140.0) * 2.2;
        float meniscus = smoothstep(0.86, 1.0, r) * 0.35;

        vec3 col = body * (0.55 + 0.45 * max(dot(n, uSunDir), 0.0));
        col = mix(col, uSkyColor, fres * 0.55);
        col += uSunColor * spec + uShallow * meniscus;
        col += vec3(1.0, 0.45, 0.15) * uHeat * 0.22 * (1.0 - r);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Side wall of the liquid column inside the glass vault. */
export function createLiquidBodyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color("#4a2009") },
      uShallow: { value: new THREE.Color("#c87a33") },
      uHeat: { value: 0.4 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vWorld;
      varying float vY;
      void main() {
        vY = position.y + 0.5;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform float uHeat;
      varying vec3 vN;
      varying vec3 vWorld;
      varying float vY;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      void main() {
        vec3 v = normalize(cameraPosition - vWorld);
        float facing = max(dot(normalize(vN), v), 0.0);
        vec3 col = mix(uDeep, uShallow, vY * 0.7 + facing * 0.3);
        // Rising convection specks: hot broth stays alive, never flat.
        vec2 g = vec2(atan(vWorld.z, vWorld.x) * 18.0, vWorld.y * 26.0 - uTime * 1.2);
        float speck = step(0.985, hash(floor(g))) * uHeat;
        col += vec3(1.0, 0.7, 0.4) * speck * 0.6;
        float rim = pow(1.0 - facing, 2.5);
        col += uShallow * rim * 0.5;
        gl_FragColor = vec4(col, 0.94);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Patch an instanced tower material so façade windows light up at night.
 * aLit (per instance) picks how "busy" a building is; uNight fades them in.
 */
export function patchCityWindows(
  material: THREE.MeshStandardMaterial,
  uniforms: { uNight: { value: number } }
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uniforms.uNight;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
         attribute float aLit;
         varying float vLit;
         varying vec3 vCityPos;
         varying float vSide;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         vLit = aLit;
         vSide = 1.0 - step(0.5, abs(normal.y));
         vCityPos = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uNight;
         varying float vLit;
         varying vec3 vCityPos;
         varying float vSide;
         float winHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         vec2 g = vec2(vCityPos.x + vCityPos.z, vCityPos.y);
         vec2 cellSize = vec2(0.6, 0.7);
         vec2 cell = fract(g / cellSize);
         vec2 id = floor(g / cellSize);
         float win = smoothstep(0.16, 0.22, cell.x) * smoothstep(0.84, 0.78, cell.x) * smoothstep(0.24, 0.3, cell.y) * smoothstep(0.8, 0.74, cell.y);
         // Fade the window grid to its average brightness at distance (no shimmer).
         float aa = clamp(1.0 - length(fwidth(g / cellSize)) * 1.6, 0.0, 1.0);
         win = mix(0.3, win, aa);
         float rnd = winHash(id + vLit * 17.0);
         float lit = step(rnd, (0.25 + vLit * 0.55) * uNight);
         vec3 warm = mix(vec3(1.0, 0.72, 0.38), vec3(0.75, 0.85, 1.0), step(0.82, rnd));
         float groundFade = step(0.25, vCityPos.y);
         totalEmissiveRadiance += warm * win * lit * vSide * groundFade * 1.35;`
      );
  };
}
