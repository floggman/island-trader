import * as THREE from 'three';

const vert = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vWave;

  void gerstner(
    vec2 dir, float steep, float amp, float len, float speed,
    inout vec3 p, inout vec3 tangent, inout vec3 binormal
  ) {
    vec2 d = normalize(dir);
    float k = 6.28318530718 / len;
    float f = k * (dot(d, p.xz) - speed * uTime);
    float sinF = sin(f);
    float cosF = cos(f);
    float qa = steep * amp;
    p.x += d.x * qa * cosF;
    p.z += d.y * qa * cosF;
    p.y += amp * sinF;

    float wa = amp * k;
    tangent += vec3(-d.x * d.x * steep * sinF, d.x * wa * cosF, -d.x * d.y * steep * sinF);
    binormal += vec3(-d.x * d.y * steep * sinF, d.y * wa * cosF, -d.y * d.y * steep * sinF);
  }

  void main() {
    vec3 p = position;
    vec3 tangent = vec3(1.0, 0.0, 0.0);
    vec3 binormal = vec3(0.0, 0.0, 1.0);

    gerstner(vec2(1.0, 0.15), 0.28, 0.07, 7.2, 0.85, p, tangent, binormal);
    gerstner(vec2(-0.4, 1.0), 0.24, 0.045, 4.4, 1.05, p, tangent, binormal);
    gerstner(vec2(0.55, -0.8), 0.2, 0.028, 2.6, 1.25, p, tangent, binormal);

    vec3 objectNormal = normalize(cross(binormal, tangent));
    vNormal = normalize(normalMatrix * objectNormal);
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorldPos = world.xyz;
    vWave = p.y;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const frag = /* glsl */ `
  uniform vec3 uDeepColor;
  uniform vec3 uMidColor;
  uniform vec3 uLightColor;
  uniform vec3 uSunDir;
  uniform vec3 uFogColor;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vWave;

  float toon(float v, float steps) {
    return floor(v * steps + 0.0001) / steps;
  }

  void main() {
    vec3 N = normalize(vNormal);
    if (!gl_FrontFacing) N = -N;

    float lit = max(dot(N, uSunDir), 0.0);
    lit = toon(lit, 3.0);

    float h = clamp(vWave * 9.0 + 0.5, 0.0, 1.0);
    h = toon(h, 3.0);

    vec3 water = mix(uDeepColor, uMidColor, h);
    water = mix(water, uLightColor, lit * 0.22);

    float crest = step(0.048, vWave);
    vec3 color = mix(water, uLightColor, crest * 0.28);

    float fogDepth = length(cameraPosition - vWorldPos);
    float fogFactor = smoothstep(32.0, 78.0, fogDepth);
    color = mix(color, uFogColor, fogFactor);

    gl_FragColor = vec4(color, 1.0);
  }
`;

export function createOcean(seaLevel: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(110, 110, 96, 96);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color(0x4ec4e0) },
      uMidColor: { value: new THREE.Color(0x73d6ea) },
      uLightColor: { value: new THREE.Color(0xb5eef8) },
      uSunDir: { value: new THREE.Vector3(12, 20, 8).normalize() },
      uFogColor: { value: new THREE.Color(0xa8dff0) },
    },
    vertexShader: vert,
    fragmentShader: frag,
    side: THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = seaLevel;
  mesh.frustumCulled = false;
  return mesh;
}

export function updateOcean(mesh: THREE.Mesh, t: number): void {
  const mat = mesh.material;
  if (mat instanceof THREE.ShaderMaterial && mat.uniforms.uTime) {
    mat.uniforms.uTime.value = t;
  }
}
