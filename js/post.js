// The picture's finish. Everywhere: film-like contrast and colour (FINISH, part of tone mapping). On computers also a last
// pass that reads the scene's depth for contact shadows in corners, haze that thickens with distance and glows towards the
// sun, and light shafts when the sun is low. Phones skip that pass and only get FINISH, which costs almost nothing.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/** Makes renderer.toneMapping = CustomToneMapping mean "ACES, then our colour finish". Call before any material compiles. */
export function installFinish() {
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `
    vec3 CustomToneMapping( vec3 color ) {
      vec3 c = ACESFilmicToneMapping( color );
      vec3 g = pow( c, vec3( 0.4545 ) );                             // work on what the eye sees
      g = mix( g, g * g * ( 3.0 - 2.0 * g ), 0.24 );                 // deeper shadows, brighter lights
      float l = dot( g, vec3( 0.25, 0.65, 0.10 ) );
      g = max( vec3( 0.0 ), mix( vec3( l ), g, 1.12 ) );             // a little more colour
      g *= mix( vec3( 0.965, 0.995, 1.03 ), vec3( 1.02, 1.003, 0.965 ), smoothstep( 0.1, 0.75, l ) ); // cool shadows, warm lights
      return pow( clamp( g, 0.0, 1.0 ), vec3( 2.2 ) );
    }`);
}

/** Phones: soft shadow edges from 4 samples instead of 16. Call before any material compiles. */
export function lightShadows() {
  const src = THREE.ShaderChunk.shadowmap_pars_fragment, from = src.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )'), to = src.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )');
  if (from < 0 || to < from) return; // another version of three.js: keep its own
  THREE.ShaderChunk.shadowmap_pars_fragment = src.slice(0, from) + `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
    vec2 px = 1.0 / shadowMapSize, uv = shadowCoord.xy - 0.5 * px, f = fract( uv * shadowMapSize );
    uv = ( floor( uv * shadowMapSize ) + 0.5 ) * px;
    shadow = mix( mix( texture2DCompare( shadowMap, uv, shadowCoord.z ), texture2DCompare( shadowMap, uv + vec2( px.x, 0.0 ), shadowCoord.z ), f.x ),
                  mix( texture2DCompare( shadowMap, uv + vec2( 0.0, px.y ), shadowCoord.z ), texture2DCompare( shadowMap, uv + px, shadowCoord.z ), f.x ), f.y );
    ` + src.slice(to);
}

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 1.0, 1.0 ); }';
const VIEW = `
  uniform sampler2D tDepth; uniform mat4 uInv; uniform vec2 uPix;
  vec3 viewAt( vec2 uv ) { vec4 p = uInv * vec4( uv * 2.0 - 1.0, texture2D( tDepth, uv ).r * 2.0 - 1.0, 1.0 ); return p.xyz / p.w; }`;
// The same from a small copy of the distances: far quicker to read many times than the full depth picture.
const NEAR = `
  uniform sampler2D tZ; uniform vec2 uPix, uTan;
  vec3 viewAt( vec2 uv ) { float z = texture2D( tZ, uv ).r; return vec3( ( uv * 2.0 - 1.0 ) * uTan * z, - z ); }`;
const quadMat = (frag, uniforms, extra = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });

export class FinishPass extends Pass {
  constructor(camera) {
    super();
    this.camera = camera;
    this.needsSwap = false;
    const inv = { value: camera.projectionMatrixInverse }, depth = { value: null }, pix = { value: new THREE.Vector2() };
    const rt = () => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.ao = rt(); this.soft = rt(); this.rays = rt();
    this.far = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, format: THREE.RedFormat, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const tz = { value: this.far.texture }, tan = { value: new THREE.Vector2() };
    // half-size copy of how far away everything is
    this.farMat = quadMat(`varying vec2 vUv; ${VIEW} void main() { gl_FragColor = vec4( texture2D( tDepth, vUv ).r >= 1.0 ? 60000.0 : - viewAt( vUv ).z, 0.0, 0.0, 1.0 ); }`, { tDepth: depth, uInv: inv, uPix: pix });
    this.look = { ao: { value: 1 }, haze: { value: 0 }, hazeCol: { value: new THREE.Color() }, sunCol: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, shafts: { value: 0 } };
    // contact shadow: how much of the space near each point is taken up by other surfaces
    this.aoMat = quadMat(`varying vec2 vUv; ${NEAR}
      uniform float uProj;
      void main() {
        vec3 p = viewAt( vUv );
        if ( -p.z > 140.0 ) { gl_FragColor = vec4( 1.0 ); return; }
        vec3 a = viewAt( vUv + vec2( uPix.x, 0.0 ) ) - p, b = p - viewAt( vUv - vec2( uPix.x, 0.0 ) ), c = viewAt( vUv + vec2( 0.0, uPix.y ) ) - p, d = p - viewAt( vUv - vec2( 0.0, uPix.y ) );
        vec3 n = normalize( cross( abs( a.z ) < abs( b.z ) ? a : b, abs( c.z ) < abs( d.z ) ? c : d ) );
        float R = 1.7, spin = 6.2832 * fract( 52.9829 * fract( dot( gl_FragCoord.xy, vec2( 0.06711, 0.00584 ) ) ) ), occ = 0.0;
        float reach = min( 0.09, R * uProj / -p.z );
        for ( int i = 0; i < 8; i ++ ) {
          float k = ( float( i ) + 0.5 ) / 8.0, t = spin + float( i ) * 2.39996;
          vec3 v = viewAt( vUv + vec2( cos( t ), sin( t ) ) * k * k * reach * vec2( uPix.x / uPix.y, 1.0 ) ) - p;
          float l2 = dot( v, v );
          occ += max( 0.0, dot( v, n ) - 0.02 - 0.0012 * -p.z ) / ( l2 + 0.06 ) * smoothstep( R * R, 0.0, l2 );
        }
        gl_FragColor = vec4( vec3( clamp( 1.0 - occ * 0.24, 0.0, 1.0 ) ), 1.0 );
        gl_FragColor.r = mix( gl_FragColor.r, 1.0, smoothstep( 60.0, 140.0, -p.z ) );
      }`, { tZ: tz, uTan: tan, uPix: pix, uProj: { value: 1 } });
    // smooth out the sampling noise without running over edges
    this.blurMat = quadMat(`varying vec2 vUv; ${NEAR}
      uniform sampler2D tAO;
      void main() {
        float z = texture2D( tZ, vUv ).r, s = 0.0, w = 0.0;
        if ( z > 140.0 ) { gl_FragColor = vec4( 1.0 ); return; }
        for ( int x = -1; x <= 1; x ++ ) for ( int y = -1; y <= 1; y ++ ) {
          vec2 q = vUv + vec2( x, y ) * uPix * 1.5; float k = exp( - abs( texture2D( tZ, q ).r - z ) * 3.0 / ( 0.4 + 0.03 * z ) );
          s += texture2D( tAO, q ).r * k; w += k;
        }
        gl_FragColor = vec4( vec3( s / w ), 1.0 );
      }`, { tZ: tz, uTan: tan, uPix: pix, tAO: { value: this.ao.texture } });
    // light shafts: open sky smeared away from the sun
    this.rayMat = quadMat(`varying vec2 vUv; uniform sampler2D tDepth; uniform vec2 uSun; uniform float uAspect;
      void main() {
        vec2 step1 = ( uSun - vUv ) / 28.0 * 0.92; float s = 0.0, k = 1.0, j = fract( 52.9829 * fract( dot( gl_FragCoord.xy, vec2( 0.06711, 0.00584 ) ) ) );
        for ( int i = 0; i < 28; i ++ ) { vec2 q = vUv + step1 * ( float( i ) + j ); vec2 e = ( q - uSun ) * vec2( uAspect, 1.0 );
          s += step( 1.0, texture2D( tDepth, clamp( q, 0.001, 0.999 ) ).r ) * exp( - dot( e, e ) * 14.0 ) * k; k *= 0.965; }
        gl_FragColor = vec4( vec3( s / 28.0 ), 1.0 );
      }`, { tDepth: depth, uSun: { value: new THREE.Vector2() }, uAspect: { value: 1 } });
    this.mainMat = quadMat(`varying vec2 vUv; ${VIEW}
      uniform sampler2D tDiffuse, tAO, tRays; uniform float uAO, uHaze, uShafts; uniform vec3 uHazeCol, uSunCol, uSunDir; uniform mat4 uWorld;
      void main() {
        vec3 c = texture2D( tDiffuse, vUv ).rgb; float z = texture2D( tDepth, vUv ).r;
        if ( z < 1.0 ) {
          vec3 v = viewAt( vUv ); float d = length( v ); vec3 dir = mat3( uWorld ) * ( v / d );
          float lum = dot( c, vec3( 0.3, 0.59, 0.11 ) );
          c *= mix( 1.0, texture2D( tAO, vUv ).r, uAO * ( 1.0 - 0.45 * smoothstep( 0.8, 3.0, lum ) ) );  // sunlit surfaces keep more of their light
          float far = min( d, 1400.0 ), k = 1.0 / 130.0, h = dir.y * far * k, y0 = max( 0.0, uWorld[ 3 ].y ) * k;
          float depth = uHaze * far * exp( - y0 ) * ( abs( h ) < 0.001 ? 1.0 : ( 1.0 - exp( - h ) ) / h ), sunward = pow( max( 0.0, dot( dir, uSunDir ) ), 6.0 );
          c = mix( c, uHazeCol + uSunCol * sunward, 1.0 - exp( - min( depth, 0.7 ) ) );
        }
        c += uSunCol * texture2D( tRays, vUv ).r * uShafts;
        gl_FragColor = vec4( c, 1.0 );
        gl_FragColor.rgb = CustomToneMapping( gl_FragColor.rgb );
        vec2 e = vUv - 0.5; gl_FragColor.rgb *= 1.0 - 0.42 * smoothstep( 0.18, 0.85, dot( e, e ) * 1.7 );  // the lens darkens towards the corners
        #include <colorspace_fragment>
        gl_FragColor.rgb += ( fract( 52.9829 * fract( dot( gl_FragCoord.xy, vec2( 0.06711, 0.00584 ) ) ) ) - 0.5 ) / 255.0;    // no banding in the sky
      }`.replace('varying vec2 vUv;', 'varying vec2 vUv;\n#include <tonemapping_pars_fragment>'), {
      tDepth: depth, uInv: inv, uPix: pix, tDiffuse: { value: null }, tAO: { value: this.soft.texture }, tRays: { value: this.rays.texture }, uWorld: { value: camera.matrixWorld }, toneMappingExposure: { value: 1 },
      uAO: this.look.ao, uHaze: this.look.haze, uHazeCol: this.look.hazeCol, uSunCol: this.look.sunCol, uSunDir: this.look.sunDir, uShafts: this.look.shafts,
    });
    this.quad = new FullScreenQuad(this.aoMat);
    this.shared = { depth, pix, tan };
  }
  setSize(w, h) {
    const W = Math.max(2, w >> 1), H = Math.max(2, h >> 1);
    this.far.setSize(W, H); this.ao.setSize(W, H); this.soft.setSize(W, H); this.rays.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.shared.pix.value.set(1 / W, 1 / H);
  }
  draw(renderer, mat, target) { this.quad.material = mat; renderer.setRenderTarget(target); this.quad.render(renderer); }
  render(renderer, write, read) {
    const cam = this.camera, { x, y } = this.shared.pix.value;
    this.shared.depth.value = read.depthTexture;
    this.aoMat.uniforms.uProj.value = cam.projectionMatrix.elements[5] / 2;
    this.shared.tan.value.set(1 / cam.projectionMatrix.elements[0], 1 / cam.projectionMatrix.elements[5]);
    this.draw(renderer, this.farMat, this.far); this.draw(renderer, this.aoMat, this.ao); this.draw(renderer, this.blurMat, this.soft);
    // shafts only while the sun is in or near the picture
    const s = this.tmp ??= new THREE.Vector3(), want = this.look.shafts.value;
    s.copy(cam.position).addScaledVector(this.look.sunDir.value, 1000).project(cam);
    const front = cam.getWorldDirection(this.dir ??= new THREE.Vector3()).dot(this.look.sunDir.value), k = want * Math.max(0, Math.min(1, (front - 0.35) * 3)) * Math.max(0, 1 - Math.max(0, Math.max(Math.abs(s.x), Math.abs(s.y)) - 1) * 1.5);
    if (k > 0.01) { this.rayMat.uniforms.uSun.value.set(s.x / 2 + 0.5, s.y / 2 + 0.5); this.rayMat.uniforms.uAspect.value = y / x; this.draw(renderer, this.rayMat, this.rays); }
    const u = this.mainMat.uniforms;
    u.tDiffuse.value = read.texture; u.toneMappingExposure.value = renderer.toneMappingExposure;
    this.look.shafts.value = k; this.draw(renderer, this.mainMat, null); this.look.shafts.value = want;
  }
}
