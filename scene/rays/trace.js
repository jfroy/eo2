// The camera's first hit comes from the raster depth and normal pass. Both
// secondary rays travel in 3D, so even a hidden or off-screen toy can be hit.
// Rigid meshes only. A raw program keeps the same cache key while preparing
// on the canvas and drawing into the offscreen, unlit normal target.
export const normalVertex = `
in vec3 position, normal;
in vec2 finish;
uniform mat4 modelViewMatrix, projectionMatrix;
uniform mat3 normalMatrix;
out vec3 viewNormal;
out float gloss;
void main(){
  gloss=finish.x;
  viewNormal=normalize(normalMatrix * normal);
  gl_Position=projectionMatrix * (modelViewMatrix * vec4(position,1.));
}
`;
export const normalFragment = `
precision highp float;
in vec3 viewNormal;
in float gloss;
out vec4 encoded;
void main(){
  // Mark grass, foliage and roads, which are too dull to trace a reflection.
  encoded=vec4(normalize(viewNormal)*.5+.5,step(-.25,gloss));
}
`;

export const vertex = `
in vec3 position;
void main(){gl_Position=vec4(position.xy,0.,1.);}
`;

export const fragment = `
precision highp float;
precision highp int;
uniform highp sampler2D hierarchy, depthMap, normalMap;
uniform int nodeCount;
uniform int lampCount;
uniform vec4 lamps[16];
uniform vec3 lampColors[16];
uniform mat4 unproject;
uniform mat3 toWorld;
uniform vec3 lightDir, sunlight, environment, horizon;
layout(location=0) out vec4 reflection;
layout(location=1) out vec4 indirect;

vec4 fetchNode(int i) {return texelFetch(hierarchy,ivec2(i&511,i>>9),0);}
vec3 reciprocal(vec3 v) {
  return mix(vec3(-1.),vec3(1.),greaterThanEqual(v,vec3(0)))/max(abs(v),vec3(1e-7));
}
vec2 interval(vec3 a, vec3 b) {
  vec3 l=min(a,b), h=max(a,b);
  return vec2(max(max(l.x,l.y),l.z), min(min(h.x,h.y),h.z));
}
// First intersection in object space. The parameter remains a world
// distance because the transformed direction is deliberately not normalized.
float intersect(vec3 p,vec3 d,float kind,out vec3 n) {
  if(kind==1.) {
    vec3 r=reciprocal(d);
    vec2 t=interval((-1.-p)*r,(1.-p)*r);
    if(t.x>t.y)return -1.;
    vec3 v=p+d*t.x;
    vec3 a=abs(v);
    n=sign(v)*step(max(a.yzx,a.zxy),a);
    return t.x;
  }
  if(kind==2.) {
    float b=dot(p,d),a=dot(d,d),c=dot(p,p)-1.;
    float disc=b*b-a*c;
    if(disc<0.)return -1.;
    float t=(-b-sqrt(disc))/a;
    n=p+t*d;
    return t;
  }
  // Finite cylinders and tapered trunks / tree crowns. Radius changes
  // linearly from the bottom to the top of the local [-1,1] interval.
  float slope=kind-3.,mid=1.-abs(slope);
  float r=mid+slope*p.y,dr=slope*d.y;
  float a=dot(d.xz,d.xz)-dr*dr;
  float b=dot(p.xz,d.xz)-r*dr;
  float c=dot(p.xz,p.xz)-r*r;
  float best=1e6;
  if(abs(d.y)>1e-7){
    float cap=-sign(d.y);
    float t=(cap-p.y)/d.y;
    vec2 q=p.xz+t*d.xz;
    float radius=mid+slope*cap;
    if(t>.002&&dot(q,q)<=radius*radius){best=t;n=vec3(0.,cap,0.);}
  }
  float disc=b*b-a*c;
  if(disc>=0.){
    float t=abs(a)<1e-8 ? -c/(2.*b) : (-b-sqrt(disc))/a;
    vec3 q=p+t*d;
    if(t>.002&&t<best&&abs(q.y)<=1.){
      best=t;
      n=vec3(q.x,-slope*(mid+slope*q.y),q.z);
    }
  }
  return best;
}

// Sky or lawn, for a ray that hits none of the toys.
vec3 miss(vec3 origin,vec3 dir,float distance) {
  vec3 radiance=mix(horizon,environment,smoothstep(-.15,.8,dir.y));
  if(dir.y<-.01 && origin.y < -distance*dir.y) radiance*=vec3(.3,.63,.17);
  return radiance;
}

vec3 trace(vec3 origin,vec3 dir,inout float distance) {
  vec3 inv=reciprocal(dir);
  vec3 radiance=miss(origin,dir,distance);
  int i=0;
  while(i<nodeCount) {
    vec4 lo=fetchNode(2*i),hi=fetchNode(2*i+1);
    if(lo.w<0.){i=max(i+1,int(-lo.w));continue;}
    vec2 t=interval((lo.xyz-origin)*inv,(hi.xyz-origin)*inv);
    if(max(t.x,0.)>min(t.y,distance)){i=max(i+1,int(lo.w));continue;}
    i++;
    int k=int(hi.w);
    if(k<0)continue;
    vec4 x=fetchNode(k),y=fetchNode(k+1),z=fetchNode(k+2),paint=fetchNode(k+3);
    mat3 axes=mat3(x.xyz,y.xyz,z.xyz);
    vec3 localN;
    float hit=intersect(origin*axes+vec3(x.w,y.w,z.w),dir*axes,paint.w,localN);
    if(hit<.002||hit>=distance)continue;
    distance=hit;
    vec3 N=normalize(axes*localN);
    vec3 light=environment*(.46+.2*N.y)+sunlight*max(0.,dot(N,lightDir));
    radiance=clamp(paint.rgb,0.,1.)*light+1.7*max(paint.rgb-1.,vec3(0.));
  }
  return radiance;
}

void main(){
  ivec2 xy=ivec2(gl_FragCoord.xy);
  vec2 uv=gl_FragCoord.xy/vec2(textureSize(depthMap,0));
  float depth=texelFetch(depthMap,xy,0).r;
  if(depth>=1.){reflection=vec4(0);indirect=vec4(0);return;}
  vec4 surface=texelFetch(normalMap,xy,0);
  vec3 normal=normalize(toWorld*(surface.xyz*2.-1.));
  vec3 origin=(unproject*vec4(uv*2.-1.,depth*2.-1.,1.)).xyz+normal*.018;
  vec3 reflected=reflect(-toWorld[2],normal);
  float lengthR=15.;
  vec3 glossy;
  if(surface.a<.5) glossy=miss(origin,reflected,lengthR);
  else {
    glossy=trace(origin,reflected,lengthR);
    // Reflect finite light sources along the unobstructed part of the ray.
    // Widen the glint with distance for the toys' satin varnish.
    for(int i=0;i<lampCount;i++){
      vec3 delta=lamps[i].xyz-origin;
      float along=dot(delta,reflected);
      if(along<=0. || along>lengthR+.26)continue;
      vec3 offset=delta-along*reflected;
      float radius=.15+.075*along;
      float kernel=exp(-dot(offset,offset)/(radius*radius));
      glossy+=lampColors[i]*kernel*lamps[i].w/(1.+.28*along*along);
    }
  }
  reflection=vec4(sqrt(min(glossy*.25,vec3(1.))),1.);

  // A stable, interleaved cosine-weighted hemisphere sample. Neighbouring
  // pixels share samples in the edge-aware resolve, even when paused.
  float u=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  float phi=6.2831853*fract(dot(gl_FragCoord.xy,vec2(.754877666,.569840296)));
  vec3 axis=abs(normal.y)<.99?vec3(0,1,0):vec3(1,0,0);
  vec3 tangent=normalize(cross(axis,normal));
  vec3 hemi=normal*sqrt(1.-u)+sqrt(u)*(cos(phi)*tangent+sin(phi)*cross(normal,tangent));
  float range=2.6;
  vec3 bounce=trace(origin,hemi,range);
  float cover=1.-smoothstep(.0,2.6,range);
  indirect=vec4(sqrt(min(bounce*cover,vec3(1.))),cover);
}
`;

// A separable bilateral filter gives the single diffuse sample a stable
// footprint without averaging foreground colours into the background.
export const filter = `
precision highp float;
uniform highp sampler2D depthMap, normalMap, source, shine;
uniform vec2 axis;
layout(location=0) out vec4 result;
layout(location=1) out vec4 polished;
vec4 sum=vec4(0.);
vec3 gloss=vec3(0.);
float weight=0.,total=0.;
void add(vec2 uv,vec2 offset,vec3 n,float z){
  vec2 q=uv+offset/vec2(textureSize(source,0));
  vec3 m=texture(normalMap,q).xyz*2.-1.;
  float dz=abs(texture(depthMap,q).r-z),far=dot(offset,offset);
  float w=exp(-far*.092)*smoothstep(.45,.97,dot(n,m))*(1.-smoothstep(.002,.007,dz));
  sum+=texture(source,q)*w;
  weight+=w;
  float spec=w*exp(-far*.19);
  gloss+=texture(shine,q).rgb*spec;
  total+=spec;
}
void main(){
  vec2 uv=gl_FragCoord.xy/vec2(textureSize(source,0));
  float z=texture(depthMap,uv).r;
  // Nothing to smooth in the sky.
  if(z>=1.){result=vec4(0.);polished=vec4(0.);return;}
  vec3 n=texture(normalMap,uv).xyz*2.-1.;
  for(int i=-4;i<=4;i++) add(uv,float(i)*axis,n,z);
  // The rim of a round sign is one pixel wide and climbs diagonally, so its
  // neighbours are in neither the same row nor the same column.
  if(weight<2.)
    for(int i=0;i<25;i++){
      vec2 at=vec2(i%5,i/5)-2.;
      if(at.x*at.y!=0.) add(uv,at,n,z);
    }
  // One ray is a coin toss. Fade its shade out where too few others agree.
  result=sum/max(2.,weight);
  polished=vec4(gloss/max(.001,total),1.);
}
`;
