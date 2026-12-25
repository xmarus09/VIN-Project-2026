// RENDERER. For each throw: (1) add its stamps into a "field" texture, so close drops fuse
// like liquid; (2) turn the field into paint on top of the canvas, dragging wet paint
// outward and mixing colours, except where a mask covers the canvas; (3) light the paint
// relief for display. There are two surfaces to paint on: the canvas, and the tape and
// stencils lying on it. Each keeps its finished picture so far in one texture (`base`).
'use strict';
function makeRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
  if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return null;
  let aspect = 1.5;
  gl.getExtension('OES_texture_float_linear');
  const compile = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, '#version 300 es\nprecision highp float;\n' + src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    return { p, u };
  };
  const NOISE = `
    float hash(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}`;
  const FULL = `out vec2 uv;void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;uv=q;gl_Position=vec4(q*2.-1.,0,1);}`;

  // Stamps: one instanced quad each. The kernel is wider than the visible drop so neighbours fuse.
  const stamp = compile(`
    layout(location=0) in vec4 a; layout(location=1) in vec3 b;
    uniform float aspect,minR,now; out vec2 d; out float k;
    void main(){ vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; d=q;
      float g=clamp((now-b.y)/.07,0.,1.); k=b.z*g;
      vec2 s=max(a.zw,vec2(minR))/.67*mix(.4,1.,g); float c=cos(b.x),n=sin(b.x); q*=s;
      vec2 w=a.xy+vec2(aspect*.5,0)+vec2(q.x*c-q.y*n,q.x*n+q.y*c);
      gl_Position=g>0.?vec4(w.x/aspect*2.-1.,1.-w.y*2.,0,1):vec4(2,2,0,1);}`, `
    in vec2 d; in float k; out vec4 o; void main(){float r=max(0.,1.-dot(d,d));o=vec4(r*r*k,0,0,1);}`);

  // Paint: rgb = colour in linear light, a = paint height.
  const paint = compile(FULL, `
    in vec2 uv; out vec4 o; uniform sampler2D base,field,mask; uniform float only; uniform vec3 colour; uniform vec2 px,centre; uniform float aspect,core,visc,seed;
    ${NOISE}
    void main(){
      float f=texture(field,uv).r;
      f+=smoothstep(.12,.3,f)*smoothstep(.9,.3,f)*.22*(noise(vec2(uv.x*aspect,uv.y)*42.+seed)-.5); // uneven edge where the sheet is thin
      float gx=texture(field,uv+vec2(px.x,0)).r-texture(field,uv-vec2(px.x,0)).r, gy=texture(field,uv+vec2(0,px.y)).r-texture(field,uv-vec2(0,px.y)).r;
      float T=.3, cov=clamp((f-T)/max(.0015,length(vec2(gx,gy))*.5)+.5,0.,1.);
      vec2 p=vec2(uv.x*aspect,1.-uv.y), r=p-centre-vec2(aspect*.5,0); float dist=length(r)+1e-5; vec2 dir=r/dist; float ang=atan(r.y,r.x);
      // radial streaks: old wet paint is pushed outward and comes through in streaks
      float st=noise(vec2(ang*9.+seed,dist*6.))*.6+noise(vec2(ang*31.+seed,dist*14.))*.4;
      float pull=core*.35*st*smoothstep(core*1.9,0.,dist);
      vec2 q=p-dir*pull; vec4 old=texture(base,uv), wet=texture(base,vec2(q.x/aspect,1.-q.y));
      float had=smoothstep(.05,.35,wet.a);
      float m=had*smoothstep(.45,.85,st)*.75*smoothstep(core*2.2,core*.2,dist)+had*.06;
      vec3 mixd=exp(mix(log(colour+.004),log(wet.rgb+.004),m))-.004;            // mixes like pigment (multiplicative), not like light
      float h=sqrt(clamp(f-T,0.,2.2))*mix(.22,1.5,visc);                         // rounded edge: a film when runny, a relief when thick
      h*=1.+.22*(st-.5)*smoothstep(0.,1.2,f);
      float covered=texture(mask,uv).r; cov*=mix(1.-covered,covered,only); // on the canvas: beside tape and stencils; on the masks: only there
      float thin=mix(mix(.8,.99,sqrt(visc)),1.,smoothstep(T,T+mix(.7,.2,sqrt(visc)),f)); // runny paint lets the ground show through
      o=vec4(mix(old.rgb,mix(old.rgb,mixd,thin),cov),mix(old.a,h+old.a*.35,cov));}`);

  const show = compile(FULL, `
    in vec2 uv; out vec4 o; uniform sampler2D base,top,cover; uniform vec2 px; uniform float aspect,masked; uniform vec3 L,V;
    ${NOISE}
    float weave(vec2 p){p*=150.;return (sin(p.x*3.14159)*sin(p.y*3.14159))*.18+.35*noise(p*vec2(.35,2.))+.35*noise(p*vec2(2.,.35));}
    // Tape and stencils (top) lie over the canvas (base) and carry their own paint.
    float on(vec2 u){return masked*texture(cover,u).r;}
    float paint(vec2 u){return mix(texture(base,u).a,texture(top,u).a,on(u));}
    float H(vec2 u){float a=paint(u),k=on(u);return a*.0075+k*.0016+weave(vec2(u.x*aspect,u.y))*.0011*exp(-a*2.2)*(1.-k*.85);}
    void main(){
      float k=on(uv); vec4 low=texture(base,uv), up=texture(top,uv), c=mix(low,up,k); vec2 e=px*1.;
      vec3 n=normalize(vec3((H(uv-vec2(e.x,0))-H(uv+vec2(e.x,0)))/(2.*e.y),(H(uv-vec2(0,e.y))-H(uv+vec2(0,e.y)))/(2.*e.y),1.));
      vec3 h=normalize(L+V); // light and eye are given in canvas space, so the shine moves as the canvas turns
      float wetness=smoothstep(.02,.25,c.a), dif=max(dot(n,L),0.)/.707;
      vec2 su=uv+vec2(-.0022/aspect,.003); float sh=smoothstep(0.,.5,paint(su)+on(su)*.5-c.a-k*.5)*.28;      // soft shadow beside thick paint
      vec3 col=c.rgb*mix(1.,dif,.62)*(1.-sh);
      vec3 rf=reflect(-V,n);
      float win=smoothstep(.12,.2,rf.x*-1.)*smoothstep(.75,.55,-rf.x)*smoothstep(.2,.3,rf.y)*smoothstep(.85,.7,rf.y); // studio window
      col+=wetness*(pow(max(dot(n,h),0.),90.)*.35+win*.16);
      o=vec4(pow(clamp(col,0.,1.),vec3(1./2.2)),1);}`);

  // A sheet of tape or stencil laid over what is there, with a soft shadow on the sheets below it.
  const sheet = compile(FULL, `in vec2 uv; out vec4 o; uniform sampler2D base,mask; uniform vec3 colour; uniform float aspect;
    float at(float x,float y){return texture(mask,uv+vec2(x/aspect,y)).r;}
    void main(){ vec4 b=texture(base,uv); float k=at(0.,0.);
      float shade=(at(-.0012,.0016)+at(-.0025,.0034)+at(-.004,.0054))*.13, rim=max(max(at(.0011,0.),at(-.0011,0.)),max(at(0.,.0011),at(0.,-.0011)))*.16;
      o=vec4(mix(b.rgb*(1.-shade-rim),colour,k),b.a*(1.-k));}`);

  let W = 0, H = 0, field; const surfaces = [];
  const smooth = () => { for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); };
  const copy = (from, to) => {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.f);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  };
  const target = (internal, format) => {
    const t = gl.createTexture(), f = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, W, H, 0, format, gl.HALF_FLOAT, null);
    smooth(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f };
  };
  const vaoEmpty = gl.createVertexArray();
  const linear = hex => [1, 3, 5].map(i => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));
  const full = (prog, fbo) => { gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, W, H); gl.useProgram(prog.p); gl.bindVertexArray(vaoEmpty); };
  const bind = (prog, name, unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(prog.u[name], unit); };
  const wipe = (t, bg) => { gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); gl.clearColor(...linear(bg), 0); gl.clear(gl.COLOR_BUFFER_BIT); };

  const loadTexture = (source, internal, format) => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    if (source) gl.texImage2D(gl.TEXTURE_2D, 0, internal, format, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, internal, 1, 1, 0, format, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); smooth(); return t;
  };
  const drop = s => { gl.deleteTexture(s.t); gl.deleteFramebuffer(s.f); };
  const paper = () => target(gl.RGBA16F, gl.RGBA);

  // Something to paint on. `only` = 1 paints just the masked area, 0 just the area around it.
  function surface(only) {
    let base, tex = [], cur;
    const ready = () => { if (!base) { base = paper(); tex = [paper(), paper()]; cur = base; } };
    const me = {
      get picture() { return cur.t; },
      free() { for (const t of [base, ...tex]) if (t) drop(t); base = cur = undefined; tex = []; },
      clear(bg) { ready(); wipe(base, bg); cur = base; },
      // Copies of the finished picture, so that a change to a late layer need not redraw early ones.
      snapshot() { const s = paper(); copy(base, s); return s; },
      restore(s) { copy(s, base); cur = base; },
      begin() { cur = base; },
      // The colour of the paint itself at a point (x, y from 0 to 1, top left first), without light, shine or shadow.
      colourAt(x, y) {
        const c = new Float32Array(4); gl.bindFramebuffer(gl.FRAMEBUFFER, (cur === tex[0] || cur === tex[1] ? cur : base).f);
        gl.readPixels(clamp(Math.floor(x * W), 0, W - 1), clamp(Math.floor((1 - y) * H), 0, H - 1), 1, 1, gl.RGBA, gl.FLOAT, c);
        return [0, 1, 2].map(i => Math.round(255 * Math.pow(clamp(c[i]), 1 / 2.2)));
      },
      lay(mask, colour) {
        const dst = cur === tex[0] ? tex[1] : tex[0]; full(sheet, dst.f); bind(sheet, 'base', 0, cur.t); bind(sheet, 'mask', 1, mask);
        gl.uniform3fv(sheet.u.colour, linear(colour)); gl.uniform1f(sheet.u.aspect, aspect); gl.drawArrays(gl.TRIANGLES, 0, 3); cur = dst;
      },
      // Draw one throw at animation time `now` over the current picture.
      layer(t, b, g, now, mask) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, field.f); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(stamp.p); gl.uniform1f(stamp.u.aspect, aspect); gl.uniform1f(stamp.u.minR, .8 / H); gl.uniform1f(stamp.u.now, now);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.bindVertexArray(g.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.n); gl.disable(gl.BLEND);
        const dst = cur === tex[0] ? tex[1] : tex[0]; full(paint, dst.f);
        bind(paint, 'base', 0, cur.t); bind(paint, 'field', 1, field.t); bind(paint, 'mask', 2, mask);
        gl.uniform3fv(paint.u.colour, linear(t.colour)); gl.uniform2f(paint.u.px, 1 / W, 1 / H); gl.uniform2f(paint.u.centre, b.cx, b.cy); gl.uniform1f(paint.u.only, only);
        gl.uniform1f(paint.u.aspect, aspect); gl.uniform1f(paint.u.core, b.core); gl.uniform1f(paint.u.visc, t.visc); gl.uniform1f(paint.u.seed, t.seed % 97);
        gl.drawArrays(gl.TRIANGLES, 0, 3); cur = dst;
      },
      bake() { // keep the current picture as the finished base
        if (cur === base) return;
        const i = tex.indexOf(cur), old = base; base = cur; tex[i] = old; cur = base;
      },
    };
    surfaces.push(me); return me;
  }

  return {
    get width() { return W; }, get height() { return H; }, get aspect() { return aspect; },
    maxSize: gl.getParameter(gl.MAX_TEXTURE_SIZE), get lost() { return gl.isContextLost(); }, // out of memory
    surface, drop,
    resize(w, h) { // surfaces lose their picture and get new textures when next used
      W = canvas.width = w; H = canvas.height = h; aspect = w / h;
      if (field) drop(field); field = target(gl.R16F, gl.RED); surfaces.forEach(s => s.free());
    },
    maskTexture: source => loadTexture(source, gl.R8, gl.RED), // white = covered; null = nothing covered
    freeMask(t) { gl.deleteTexture(t); },
    destroy() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
    upload(b) { // stamps of one burst to the GPU
      const d = new Float32Array(b.stamps.length * 7);
      b.stamps.forEach((s, i) => d.set([s.x, s.y, s.rx, s.ry, s.rot, s.time, s.k], i * 7));
      const vao = gl.createVertexArray(), buf = gl.createBuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 28, 0); gl.vertexAttribDivisor(0, 1);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 16); gl.vertexAttribDivisor(1, 1);
      return { vao, buf, n: b.stamps.length };
    },
    free(g) { if (g) { gl.deleteVertexArray(g.vao); gl.deleteBuffer(g.buf); } },
    // light and eye: unit vectors in canvas space (x right, y up, z out of the canvas).
    // `top` and `cover` are the painted masks and where they lie; leave them out when there are none.
    present(light, eye, canvasSurface, top, cover) {
      full(show, null); bind(show, 'base', 0, canvasSurface.picture); bind(show, 'top', 1, (top ?? canvasSurface).picture); bind(show, 'cover', 2, cover ?? canvasSurface.picture);
      gl.uniform1f(show.u.masked, top ? 1 : 0); gl.uniform2f(show.u.px, 1 / W, 1 / H); gl.uniform1f(show.u.aspect, aspect); gl.uniform3fv(show.u.L, light); gl.uniform3fv(show.u.V, eye); gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
