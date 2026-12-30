import * as T from "three";

const vertexShader = `
precision highp float;
in vec3 position;
in vec2 uv;
uniform mat4 modelMatrix, modelViewMatrix, projectionMatrix;
uniform bool facing;
out vec2 at;
void main() {
  at = uv;
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  if (facing) {
    view = modelViewMatrix[3];
    view.xy += position.xy * vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
  }
  gl_Position = projectionMatrix * view;
}`;
const fragmentShader = `
precision highp float;
uniform sampler2D map;
uniform vec3 color;
uniform float opacity;
in vec2 at;
out vec4 pixel;
void main() {
  vec4 c = vec4(color, opacity) * texture(map, at);
  vec3 srgb = mix(pow(c.rgb, vec3(0.41666)) * 1.055 - 0.055, c.rgb * 12.92, vec3(lessThanEqual(c.rgb, vec3(0.0031308))));
  pixel = vec4(srgb, c.a);
}`;

// An unlit, transparent picture for signs, shading, steam and glows. It replaces
// Three's basic and sprite materials, whose general programs each take an iPhone
// about as long to link as half of the paint program.
export class Picture extends T.RawShaderMaterial {
  constructor({ map, color = 0xffffff, sprite = false, ...options }) {
    const tint = new T.Color(color);
    super({
      glslVersion: T.GLSL3,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      uniforms: {
        map: { value: map },
        color: { value: tint },
        opacity: { value: 1 },
        facing: { value: sprite },
      },
      ...options,
    });
    this.map = map;
    this.color = tint;
  }
  onBeforeRender() {
    this.uniforms.opacity.value = this.opacity;
  }
  // Share the texture. Three would copy it along with the other uniforms.
  clone() {
    const { map, color, blending, opacity, visible } = this;
    const sprite = this.uniforms.facing.value;
    return new Picture({ map, color, sprite, blending, opacity, visible });
  }
}
