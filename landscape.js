// A low-resolution lakeshore, drawn once per resize. Only stars and ripples move.
export function paintLake(canvas) {
  const ctx = canvas.getContext("2d", { alpha: false });
  const still = document.createElement("canvas");
  const c = still.getContext("2d", { alpha: false });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const h = 256, water = 194;
  let w, stars, ripples, frame = 0, timer;
  let seed;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  function rect(x, y, width, height, color, brush = c) {
    brush.fillStyle = color;
    brush.fillRect(Math.floor(x), Math.floor(y), Math.ceil(width), Math.ceil(height));
  }
  function wash(top, bottom, stops) {
    const g = c.createLinearGradient(0, top, 0, bottom);
    for (const [at, color] of stops) g.addColorStop(at, color);
    rect(0, top, w, bottom-top, g);
  }
  function pine(x, y, size, shade) {
    rect(x, y-size, Math.max(1, size/22), size, shade);
    for (let i=2; i<size*.9; i++) {
      const side = (i*.18 + .6) * (.6 + .35*((i%5)/4) + random()*.35);
      rect(x-side, y-size+i, side*2, 1, shade);
      if (i%3 === 0) rect(x-side*.72, y-size+i+1, side*1.4, 1, shade);
    }
  }
  // Midpoint displacement preserves the main peaks while roughening the slopes.
  function ridge(knots, color, lit, snow) {
    const heights = [];
    function segment(x1,y1,x2,y2) {
      if (x2-x1 <= 1) { heights[x1] = Math.floor(y1); return; }
      const x = (x1+x2)>>1;
      const y = (y1+y2)/2 + (random()-.5)*Math.min(9, Math.pow(x2-x1,.68));
      segment(x1,y1,x,y);
      segment(x,y,x2,y2);
    }
    for (let i=1; i<knots.length; i++) {
      const [a,b] = knots[i-1], [d,e] = knots[i];
      segment(Math.floor(w*a),b,Math.floor(w*d),e);
    }
    for (let x=0; x<w; x++) {
      const y = heights[x];
      const slope = heights[Math.min(w-1,x+3)] - heights[Math.max(0,x-3)];
      const facing = x<w*.53 ? slope : -slope;
      rect(x,y,1,water-y,color);
      if (!lit) continue;
      const depth = Math.floor(Math.max(0, facing*1.7 + random()*3));
      rect(x,y,1,Math.min(water-y,depth),lit);
      if (snow && y<160 && depth>1) {
        const len = Math.min(depth, 1+(160-y)*.42+random()*2);
        rect(x,y,1,len,snow);
        if (random()<.6) rect(x,y+len+1,1,1,lit);
      }
    }
    return heights;
  }
  function sky() {
    wash(0,water,[[0,"#0a141e"],[.38,"#142536"],[.63,"#2c4659"],[.78,"#796477"],[.91,"#dc927c"],[1,"#ffcb98"]]);
    stars = [];
    for (let i=0; i<w*.62; i++) {
      const x = Math.floor(random()*w), y = Math.floor(random()*152);
      if (y<32 || (Math.abs(x-w/2)<Math.min(w*.32,105) && y<134)) continue;
      const bright = random();
      rect(x,y,1,1,bright>.92?"#cbd5c9":"#aec7cb66");
      if (bright>.97) {
        rect(x-1,y,3,1,"#aec3ca77");
        rect(x,y-1,1,3,"#aec3ca77");
      }
      if (bright>.65) stars.push([x,y,random()*6]);
    }
    const mx = Math.floor(w*(w < 300 ? .88 : .77)), my = w < 300 ? 71 : 92;
    const r = w<300 ? 9 : 12;
    const glow = c.createRadialGradient(mx,my,2,mx,my,4*r);
    glow.addColorStop(0,"#f2e2ae38");
    glow.addColorStop(1,"#f2e2ae00");
    rect(mx-4*r,my-4*r,8*r,8*r,glow);
    for (let y=-r; y<=r; y++) for (let x=-r; x<=r; x++) {
      if (x*x+y*y <= r*r && (x-5)**2+(y+4)**2 > r*r*.84)
        rect(mx+x,my+y,1,1,"#ffebbf");
    }
    for (let i=0; i<w/5; i++) {
      const x = random()*w, y = 131+random()*49;
      rect(x,y+6,3+random()*36,1+random()*1.6,y<151?"#caafca18":"#ffc4ae35");
    }
  }
  function cabin(x,y) {
    rect(x-9,y-10,19,11,"#432e32");
    rect(x-4,y-15,2,7,"#382c30");
    for (let i=0; i<4; i++) rect(x-4+i,y-17-i*2,3,1,"#eccfb440");
    for (let i=0; i<8; i++) {
      rect(x-5-i,y-15+i,10+i*2,1,"#162932");
      rect(x+4-i,y-15+i,i*2+1,1,"#734538");
      rect(x+4+i,y-15+i,2,1,"#241e29");
    }
    rect(x+3,y-9,3,3,"#ffc775");
    rect(x-7,y-6,5,4,"#ffb864");
    rect(x-5,y-6,1,4,"#855043");
    rect(x+2,y-5,4,6,"#211f27");
    rect(x+7,y-5,1,3,"#ffdb94");
    rect(x-11,y,23,2,"#0d1c21");
  }
  function draw() {
    w = Math.max(160,Math.round(canvas.clientWidth*h/canvas.clientHeight));
    canvas.width = still.width = w;
    canvas.height = still.height = h;
    seed = 4711;
    sky();
    ridge([[0,128],[.12,156],[.23,135],[.33,161],[.41,148],[.51,174],[.62,152],[.7,164],[.85,142],[1,128]],
      "#635d76","#947582","#d9a197");
    ridge([[0,149],[.12,125],[.24,156],[.29,148],[.4,174],[.45,165],[.55,181],[.67,156],[.71,163],[.8,140],[.9,159],[1,128]],
      "#334558","#51617a","#ac93a0");
    wash(155,water,[[0,"#cf9e9b00"],[1,"#f1a68e80"]]);
    const hills = ridge([[0,148],[.18,165],[.25,178],[.36,175],[.5,190],[.58,186],[.68,177],[.76,178],[.91,151],[1,147]],"#264250");
    for (let x=0; x<w; x+=2) pine(x,hills[x]+2,3+random()*6,"#264250");
    wash(174,water,[[0,"#91b7b100"],[1,"#769c9f85"]]);
    const near = ridge([[0,160],[.2,184],[.31,187],[.39,193],[.6,194],[.73,187],[.84,182],[1,153]],"#112c34");
    for (let x=0; x<w; x+=2) {
      const edge = Math.abs(x/w-.5);
      if (edge>.13) pine(x,near[x]+2,2+random()*edge*48,"#112c34");
    }
    const house = Math.floor(w*.26);
    cabin(house,189);
    for (let x=0; x<w; x++) {
      if (x < w*.41 || x>w*.64) rect(x,191+random()*2,1,3,"#112830");
      if (x>w*.66 && x<w*.79 && random()>.91) rect(x,189,2,1,"#ffce87");
    }
    // Fragment the reflection into horizontal strips of different lengths.
    wash(water,h,[[0,"#876d78"],[.3,"#3a5060"],[1,"#112832"]]);
    c.globalAlpha = .55;
    for (let y=0; y<h-water; y++) {
      const offset = Math.floor((random()-.5)*(2+y*.26));
      c.drawImage(still,0,water-1-y, w,1, offset,water+y,w,1);
    }
    c.globalAlpha = 1;
    ripples=[];
    for (let i=0; i<w*1.5; i++) {
      const x=random()*w, y=water+random()*48;
      rect(x,y,1+random()*10,1,random()>.5?"#8fb6bf2b":"#071b2b49");
      if (i%14===0 && x>w*.34 && x<w*.72) ripples.push([x,y,random()*6,false]);
    }
    for (let i=0; i<9; i++) {
      ripples.push([house-6+random()*8,water+2+i*2,random()*5,true]);
    }
    for (let x=0; x<w; x++) {
      const edge=Math.abs(x/w-.5)*2;
      const bank=249-44*edge**3+random()*2;
      rect(x,bank,1,h-bank,"#091318");
    }
    for (const [x,size] of [[.005,106],[.053,69],[.10,54],[.155,29],[.195,22],[.81,19],[.86,44],[.915,77],[.97,102],[1,68]]) {
      pine(x*w,242,size,"#091318");
    }
    wash(214,h,[[0,"#09131800"],[.82,"#091318e8"],[1,"#091318"]]);
    animate();
  }
  function animate() {
    ctx.drawImage(still,0,0);
    for (const [x,y,phase] of stars) {
      ctx.globalAlpha = .32+.28*Math.sin(frame*.12+phase);
      rect(x,y,1,1,"#fcf0ca",ctx);
    }
    for (const [x,y,phase,warm] of ripples) {
      const wave = Math.sin(frame*.085+phase);
      ctx.globalAlpha = (.38+.24*wave)*Math.max(0,1-(y-water)/39);
      rect(x+wave*2,y,warm?3:5,1,warm?"#ffc47a":"#9cccd0",ctx);
    }
    ctx.globalAlpha = 1;
    frame++;
  }
  function motion() {
    clearInterval(timer);
    if (!reduced.matches && !document.hidden) timer = setInterval(animate,160);
  }
  draw();
  new ResizeObserver(draw).observe(canvas);
  document.addEventListener("visibilitychange",motion);
  reduced.addEventListener("change",motion);
  motion();
}
