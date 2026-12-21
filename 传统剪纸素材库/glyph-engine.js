'use strict';
// Plain script so the same renderer also works with a double-clicked file:// gallery.
window.paperGlyph = (() => {
const options={letter:['福','囍','寿','喜','春'],sun:['梅花','彩蝶','福','喜'],cut:['素面','双叶','月牙','菱花','缠枝'],flower:['梅花','彩蝶','寿桃','鹊与牡丹'],edge:['双环','花瓣','回纹']};
const sets=[
 [['梅开纳福',1,0,1],['福蝶迎春',2,1,2],['福寿双全',3,2,0]],
 [['蝶舞双喜',1,1,1],['花好月圆',3,0,0],['桃喜连枝',2,2,2]],
 [['仙桃贺寿',2,2,1],['梅香长寿',1,0,2],['蝶恋长春',3,1,0]],
 [['喜鹊登枝',1,3,1],['喜结连理',2,0,2],['蝶报喜讯',3,1,0]],
 [['梅开迎春',1,0,1,0],['春到福来',2,3,0,2],['春喜同堂',3,1,2,3]]
];

function create(canvas){
 const c=canvas.getContext('2d',{willReadFrequently:true}),N=canvas.width;
 let state;
const red='#b71e29',tau=Math.PI*2;
function local(x,y,r,fn,sx=1,sy=1){
 c.save();c.translate(x,y);c.rotate(r);c.scale(sx,sy);fn();c.restore();
}
function carve(fn){c.save();c.globalCompositeOperation='destination-out';fn();c.restore()}
function disk(x,y,r){c.beginPath();c.arc(x,y,r,0,tau);c.fill()}
function ring(x,y,r,w){c.beginPath();c.arc(x,y,r,0,tau);c.lineWidth=w;c.stroke()}
function path(d,w=0){const p=new Path2D(d);if(w){c.lineWidth=w;c.stroke(p)}else c.fill(p)}
function line(x,y,X,Y,w){c.beginPath();c.moveTo(x,y);c.lineTo(X,Y);c.lineWidth=w;c.stroke()}
function repeat(n,fn){for(let i=0;i<n;i++)local(0,0,tau*i/n,()=>fn(i))}
function mirror(fn){fn();local(0,0,0,fn,-1,1)}
function leaf(x,y,r,k=1){local(x,y,r,()=>path('M0 0 Q-17 -18 0 -36 Q17 -18 0 0'),k,k)}
// Centre lines are drawn first. Carving stays inside a band narrower than each stroke.
function singleXi(bar,box,decorate){
 bar(-180,-198,180,-198,33);bar(0,-228,0,-136,34);bar(-147,-137,147,-137,30);
 box(-135,-81,135,-15,30);
 for(const sign of [-1,1])bar(sign*96,-12,sign*68,52,32);
 bar(-205,51,205,51,34);box(-156,115,156,211,35);
 if(decorate)mirror(()=>local(71,163,0,()=>{
  path('M0 36 C-87 -7 -34 -49 0 -18 C34 -49 87 -7 0 36');
  carve(()=>path('M0 22 C-58 -10 -23 -33 0 -6 C23 -33 58 -10 0 22'))
 }))
}
function spring(bar,box){
 bar(-157,-197,157,-197,32);bar(-137,-129,137,-129,32);bar(-204,-61,204,-61,36);
 path('M13 -235 Q-21 -29 -226 64 M49 -61 Q105 21 225 62',37);
 box(-127,24,127,219,30);
 if(!state.inlay){bar(-127,122,127,122,29);return}
 local(0,122,0,sunWindow)
}
function sunWindow(){
  if(state.sun===0){
   mirror(()=>{path('M-122 0 Q-74 -50 -38 0 Q-82 43 -122 0');carve(()=>leaf(-100,0,Math.PI/2,1.44))});
   local(0,0,0,blossom,1.48,1.48)
  }else if(state.sun===1){
   local(0,0,0,butterfly,1.62,1.62);
   mirror(()=>path('M0 44 Q60 84 118 2',9))
  }else{
   // Use the same hand-drawn skeletons for nested characters, without their decorations.
   local(0,0,0,()=>glyph(state.sun===2?0:3,false),.42,.34)
  }
}
function seal(bar,box,letter){
 if(letter===0){
  path('M-213 -171 Q-159 -202 -96 -171 M-230 -92 Q-149 -117 -75 -96 M-155 -100 V204 M-156 -78 Q-178 35 -239 83 M-144 -59 Q-105 -32 -81 41',32);
  path('M-47 -189 Q72 -247 195 -166',36);
  path('M-30 -118 Q73 -150 173 -106 V-46 H-30 Z',30);
  path('M-44 14 H203 V136 Q177 213 -44 217 Z',37);
  bar(72,16,72,201,31);bar(-44,106,202,106,31);
 }else{
  ring(0,0,246,16);
  path('M0 -240 V-154 M-113 -189 H113 M-166 -147 H166 M-192 -96 H163 V-44 H-160 V10 H200 M-222 -29 V50 H-40 V103 H-178 V155 H-40 V218 M35 55 H202 M128 13 V183 H60 M39 110 L65 135',24);
  path('M-59 198 Q-133 169 -159 146 M-200 -98 Q-232 -12 -218 44',20);
  if(state.cut===4)carve(()=>{
   local(0,-96,0,()=>vine(266,24));
   local(0,10,0,()=>vine(280,24))
  });
 }
}

// Negative-space motifs use a local baseline. Short spans get a bud, long
// spans grow a stem with leaves of different lengths and a five-petal bloom.
function vine(span,width){
 local(0,0,0,()=>{
  if(span<95){
   path('M-32 5 Q-21 -11 6 -3 Q-9 7 -32 5 M-2 4 Q9 -5 28 0 Q15 10 -2 4');
   return
  }
  const half=span/2;
  function sprig(){
   path('M0 0 C17 -7 31 8 51 1 Q64 -4 74 -3',3);
   path('M12 -2 Q22 -13 42 -9 Q29 -2 12 -2 M26 3 Q46 1 57 10 Q37 11 26 3 M52 1 Q67 -11 86 -6 Q69 -1 52 1');
  }
  if(span<145){local(-half*.9,0,0,sprig,span/96,1);return}
  mirror(()=>local(7,0,0,sprig,(half-7)/88,1));
  repeat(5,()=>local(0,-5,0,()=>path('M0 5 C-11 -4 0 -11 4 -4 Q6 0 0 5')));
 },span<95?span/70:1,width/36)
}

// Rounded modern forms. Keep the existing 福 and use familiar 士、寸、日
// structures in the other letters. zhuan remains the saved-session key.
function roundGlyph(letter){
 function accent(x,y,angle,length,width=32){
  if(!state.cut)return;
  carve(()=>local(x,y,angle,()=>{
   if(state.cut===4)return vine(length,width);
   local(0,0,0,()=>{
    if(state.cut===1)path('M-50 5 Q-35 -12 5 -3 Q-21 9 -50 5 M-4 4 Q18 -6 47 -4 Q31 11 -4 4');
    if(state.cut===2)path('M-50 6 Q-7 -17 50 3 Q4 -1 -50 6');
    if(state.cut===3)path('M-49 2 Q-23 1 0 -8 Q22 1 49 -2 Q19 1 0 8 Q-20 0 -49 2');
   },length/100,width/34)
  }))
 }
 function joy(){
  path('M0 -225 V-134 M-174 -195 Q0 -186 174 -195 M-134 -134 H134',30);
  path('M0 -79 C-105 -79 -132 -80 -132 -45 C-132 -10 -105 -11 0 -11 C105 -11 132 -10 132 -45 C132 -80 105 -79 0 -79 Z',29);
  mirror(()=>path('M-98 -9 Q-93 27 -66 53',30));
  path('M-203 52 Q0 58 203 52',32);
  path('M0 115 C-115 115 -153 109 -153 165 C-153 219 -115 218 0 218 C115 218 153 219 153 165 C153 109 115 115 0 115 Z',34);
  mirror(()=>{accent(94,-192,-.025,135,29);accent(131,54,-.02,117)});
  accent(0,-79,0,154,27);accent(0,218,0,200)
 }
 if(letter===3)return joy();
 if(letter===1){
  mirror(()=>local(118,0,0,joy,.53,.97));
  line(-22,51,22,51,31);
  return
 }
 if(letter===0){
  path('M-203 -199 Q-151 -193 -106 -201 M-225 -118 H-77 M-151 -118 V212 M-210 -53 Q-204 93 -228 160 M-92 -53 Q-93 81 -69 153',33);
  path('M-19 -203 Q88 -196 187 -203 M84 -133 C-38 -133 -40 -33 84 -33 C209 -33 207 -133 84 -133 Z',34);
  path('M84 32 C-12 32 -32 49 -32 126 C-32 205 -3 220 84 220 C174 220 200 205 200 126 C200 49 178 32 84 32 Z M84 32 V220 M-32 126 H200',34);
  accent(-151,61,Math.PI/2,209);accent(84,-199,0,150);
  accent(84,126,0,154);accent(-151,-118,0,94);
  return
 }
 if(letter===2){
  path('M-164 -183 Q0 -174 164 -183 M-137 -111 H137 M-202 -38 Q0 -31 202 -38',34);
  path('M9 -227 C8 -53 -38 81 -207 160',39);
  path('M-76 56 Q58 60 205 54 M114 -35 V156 Q114 231 34 204 M-44 119 Q-31 145 -7 156',35);
  mirror(()=>accent(91,-180,-.025,122));
  accent(-91,-35,.02,170);accent(109,57,-.02,158);
  accent(114,119,Math.PI/2,88);
  if(state.cut)carve(()=>path('M-178 146 Q-123 100 -75 62 Q-105 112 -178 146'));
  return
 }
 // Keep the sun centred below two sweeping, balanced strokes.
 path('M-154 -187 Q0 -177 154 -187 M-127 -117 H127 M-205 -50 Q0 -45 205 -50',33);
 path('M8 -225 C3 -80 -62 10 -218 68 M58 -48 Q102 27 218 68',36);
 path('M0 31 C-118 31 -126 36 -126 124 C-126 212 -118 217 0 217 C118 217 126 212 126 124 C126 36 118 31 0 31 Z',33);
 if(state.inlay)local(0,124,0,sunWindow,1,.93);
 else line(-126,124,126,124,30);
 mirror(()=>{accent(87,-184,-.025,114);accent(129,-49,-.02,124)});
 accent(0,217,0,154);
 if(state.cut)carve(()=>mirror(()=>path('M86 -12 Q129 23 193 58 Q129 39 86 -12')));
}

function glyph(letter=state.letter,decorate=state.inlay){
 if(state.zhuan && letter===state.letter){
  roundGlyph(letter);
  return
 }
 const bars=[];
 function bar(x,y,X,Y,w=40){line(x,y,X,Y,w);bars.push([x,y,X,Y,w])}
 function box(x,y,X,Y,w){bar(x,y,X,y,w);bar(x,Y,X,Y,w);bar(x,y,x,Y,w);bar(X,y,X,Y,w)}
 if(letter===state.letter && state.seal && (letter===0||letter===2))seal(bar,box,letter);
 else if(letter===3)singleXi(bar,box,decorate);
 else if(letter===4)spring(bar,box);
 else if(letter===0){
  if(!decorate)bar(-174,-215,-147,-171,46);
  bar(-214,-141,-93,-141,44);
  bar(-93,-141,-218,36,44);bar(-153,-52,-153,219,47);bar(-146,-38,-72,39,38);
  bar(-55,-208,209,-208,42);box(-32,-133,188,-55,36);
  box(-47,20,207,210,39);bar(80,24,80,207,34);bar(-42,115,206,115,33);
 }else if(letter===1){
  for(let x of [-118,118]){
   bar(x-95,-192,x+95,-192,31);bar(x,-227,x,-137,35);bar(x-80,-133,x+80,-133,28);
   box(x-76,-79,x+76,-12,29);
   bar(x-58,-9,x-39,50,29);bar(x+58,-9,x+39,50,29);
   box(x-83,113,x+83,213,36);
  }
  bar(-222,52,222,52,32);
 }else{
  bar(-175,-184,173,-184,40);bar(-152,-109,150,-109,36);
  bar(-209,-32,212,-32,42);
  path('M18 -225 C-1 -22 -66 86 -211 164',52);
  bar(-74,61,213,61,40);bar(111,-29,111,210,44);bar(111,210,43,210,44);
  bar(-35,120,6,162,39);
  if(state.cut===2)carve(()=>path('M20 -207 Q6 -8 -122 92 Q-3 -24 20 -207'));
 }
 if(!state.cut||letter!==state.letter)return;
 carve(()=>{for(const [x,y,X,Y,w] of bars){
  const len=Math.hypot(X-x,Y-y),n=Math.floor((len-w*.65)/49);
  if(n<1)continue;
  local((x+X)/2,(y+Y)/2,Math.atan2(Y-y,X-x),()=>{
   if(state.cut===4)return vine(len-w*.85,w);
   const step=(len-w*.65)/n;
   for(let i=0;i<n;i++)local((i-(n-1)/2)*step,0,0,()=>{
    if(state.cut===1){mirror(()=>leaf(2,0,1.23,.52));disk(0,6,2.8)}
    if(state.cut===2){path('M-21 5 Q-4 -19 17 2 Q-4 -6 -21 5');disk(17,4,3.6)}
    if(state.cut===3){mirror(()=>path('M5 0 L16 -6 L21 0 L16 6Z'));disk(0,0,3.8)}
   },Math.min(step/49,1.25),w/40)
  })
 }});
}
// Each of these ornaments replaces a stroke or grows from a counter.
function inlay(){
 if(state.letter===0){
  path('M-152 -151 Q-153 -192 -205 -212',10);
  local(-176,-205,0,blossom,.79,.79);
  leaf(-151,-162,1.02,1.2);
  leaf(-155,-158,-1.38,1.1);
  for(const x of [17,143])for(const y of [67,163]){
   local(x,y,0,()=>{
    mirror(()=>{path('M-3 27 Q-1 -15 46 -21 Q34 16 -3 27');carve(()=>path('M5 17 Q15 -2 36 -15 Q23 1 5 17'))});
    leaf(0,4,0,.96)
   })
  }
 }else if(state.letter===1){
  for(const x of [-118,118])local(x,163,0,()=>{
   path('M0 36 C-87 -7 -34 -49 0 -18 C34 -49 87 -7 0 36');
   carve(()=>path('M0 22 C-58 -10 -23 -33 0 -6 C23 -33 58 -10 0 22'));
   mirror(()=>{path('M32 12 Q65 -5 65 -28 Q43 -25 32 12')})
  })
 }else{
  path('M-98 76 C-97 143 -204 198 -197 158 Q-194 142 -186 151',8);
  local(-125,158,.15,peach,1.12,1.12);
  path('M-83 194 Q-17 200 25 224 Q-55 236 -83 194');
  carve(()=>path('M-64 203 L7 223 Q-48 217 -64 203'))
 }
}

// A single radial unit spans 30 degrees. Tendrils join neighbouring units.
function blossom(){
 repeat(6,()=>{
  path('M-10 -6 C-45 -34 -16 -63 0 -51 C16 -63 45 -34 10 -6 Z');
  carve(()=>{leaf(0,-17,0,.77);mirror(()=>path('M8 -17 Q25 -36 10 -44 Q18 -34 8 -17'))})
 });
 disk(0,0,18);carve(()=>{disk(0,0,5);repeat(8,()=>disk(0,-12,2.7))})
}
function peach(){
 path('M0 39 C-56 36 -57 -12 -24 -32 Q-6 -41 -5 -57 Q7 -49 12 -39 C65 -14 52 36 0 39');
 carve(()=>{path('M-6 30 C-60 1 -16 -30 -6 -36 C-26 -14 -41 4 -6 30');path('M6 24 Q33 -1 12 -27 Q49 3 6 24');leaf(-6,10,.26,.7)});
 mirror(()=>{path('M0 33 Q24 12 64 6 Q44 53 0 43');carve(()=>path('M8 38 Q28 25 53 14 Q31 34 8 38'))})
}
function butterfly(){
 mirror(()=>{
  path('M0 5 Q13 -44 67 -49 Q51 -37 58 -24 Q64 -5 32 4 Q60 7 46 29 Q33 45 15 28 L5 16Z');
  carve(()=>{path('M10 -2 Q27 -32 51 -39 Q31 -23 10 -2');leaf(16,0,1.12,.83);disk(47,-14,5);disk(30,19,8);leaf(12,10,2.65,.49)});
  path('M0 -10 Q5 -40 21 -47',4);disk(21,-47,4)
 });line(0,-13,0,32,12);disk(0,-15,8)
}
// A pair of inward-facing long-tailed birds perched on flowering branches.
function magpie(){
 path('M-16 12 Q-52 -7 -32 -29 Q-18 -47 7 -30 L36 -34 L11 -21 Q17 6 41 16 Q10 42 -16 12 M-11 10 Q32 -6 94 33 Q47 22 31 24 Q61 29 89 51 Q45 31 9 34 Z');
 carve(()=>{disk(-15,-25,4);path('M-29 -12 Q-18 14 16 14 Q-2 27 -29 -12 M-9 -8 Q12 -11 32 9 Q4 5 -9 -8')});
 path('M-8 17 L-13 42 M5 23 L3 43 M-80 29 Q-4 59 66 35',6);
 leaf(-35,40,-1.05,.99);leaf(-40,40,-.44,.86)
}
function peony(){
 repeat(8,()=>{
  path('M0 0 Q-39 -48 -16 -47 Q-8 -66 6 -52 Q31 -55 19 -29Z');
  carve(()=>path('M-10 -43 Q-1 -14 14 -38 Q2 -1 -10 -43'))
 });
 local(0,0,.4,blossom,.56,.56)
}

function wreath(){
 ring(0,0,338,9);ring(0,0,351,5);
 repeat(12,i=>{
  local(0,-410,0,()=>{
   mirror(()=>{
    path('M0 56 Q39 63 70 25 C108 -21 70 -36 65 -12 C62 0 75 0 75 -7',6);
    path('M51 46 Q88 12 110 20 Q83 47 51 46');
    carve(()=>path('M62 41 Q83 26 99 24 Q82 33 62 41'));
    leaf(84,9,.52,.83);leaf(83,9,-.03,.74);
    disk(98,10,4);
   });
   line(0,60,0,30,8);
   if(state.flower===0)blossom();
   if(state.flower===1)butterfly();
   if(state.flower===2)peach();
   if(state.flower===3){
    if([2,10,4,8].includes(i))local(0,0,0,magpie,i<6?1:-1,1);
    else if(i%3===0)peony();else blossom()
   }
   if(state.edge===1){
    path('M-107 -1 Q-84 -48 -55 -52 Q0 -105 55 -52 Q84 -48 107 -1',8);
    mirror(()=>{leaf(50,-46,.98,.8);disk(77,-37,5)});
    line(0,-77,0,-48,7)
   }else {
    line(0,-61,0,-47,7);
    mirror(()=>{path('M44 -33 Q65 -73 101 -44 Q81 -23 44 -33');carve(()=>leaf(54,-36,1.25,.9))})
   }
  });
  local(0,0,Math.PI/12,()=>{line(0,-351,0,-378,7);disk(0,-385,12);carve(()=>disk(0,-385,5))})
 });
 if(state.edge===0){ring(0,0,471,7);ring(0,0,483,5)}
 if(state.edge===2){
  ring(0,0,468,7);ring(0,0,491,6);
  repeat(72,()=>{path('M-21 -469 V-483 H3 V-476 H-9 M21 -490 V-475 H11',4)})
 }
 // Four inward growing sprays frame the square letter.
 repeat(4,()=>local(0,-337,0,()=>{
  mirror(()=>{
   path('M0 1 Q42 49 110 37 Q143 32 146 57 C148 84 111 73 124 55',7);
   path('M28 22 Q59 8 90 22 Q51 42 28 22');
   carve(()=>path('M36 22 Q58 16 80 22 Q57 24 36 22'));
   leaf(77,39,2.03,.94);leaf(72,39,2.72,.66);
   disk(151,50,5)
  });
  local(0,42,0,blossom,.74,.74);line(0,72,0,84,8)
 }));
}
// Label ink with four-neighbour connectivity. Expand simultaneous wave fronts
// into the white space, joining the nearest distinct regions first.
const size=N*N,labels=new Int32Array(size),queue=new Int32Array(size),origin=new Int32Array(size);
function pixels(){
 const rgba=c.getImageData(0,0,N,N).data,a=new Uint8Array(size);
 for(let i=0;i<size;i++)a[i]=+(rgba[4*i+3]>=128);
 return a
}
function components(a,join=false,paired=symmetric(),width=13){
 labels.fill(0);let total=0,tail=0;
 const moves=[1,-1,N,-N];
 for(let i=0;i<size;i++){
  if(!a[i]||labels[i])continue;
  let head=tail;labels[i]=++total;queue[tail++]=i;
  while(head<tail){
   const p=queue[head++];origin[p]=p;
   for(const d of moves){
    if((d===1 && p%N===N-1)||(d===-1 && p%N===0))continue;
    const q=p+d;if(a[q]&&!labels[q]){labels[q]=total;queue[tail++]=q}}
  }
 }
 if(!join||total<2)return total;
 const parent=Array.from({length:total+1},(_,i)=>i);
 function root(i){while(i!==parent[i])i=parent[i]=parent[parent[i]];return i}
 let groups=total;
 for(let i=0;i<tail&&groups>1;i++){
  const p=queue[i];

  for(const d of moves){
   const q=p+d;
   if(q<0||q>=size||(d===1&&p%N===N-1)||(d===-1&&p%N===0))continue;
   if(!labels[q]){origin[q]=origin[p];labels[q]=labels[p];queue[tail++]=q;continue}
   if(labels[p]===labels[q])continue;
   const u=root(labels[p]),v=root(labels[q]);
   if(u===v)continue;
   parent[v]=u;groups--;
   const s=origin[p],t=origin[q];
   const x=s%N+.5,y=Math.floor(s/N)+.5,X=t%N+.5,Y=Math.floor(t/N)+.5;
   line(x,y,X,Y,width);
   if(paired)line(N-x,y,N-X,Y,width)
  }
 }
 return total
}
// Follow oriented pixel boundaries, then simplify each closed contour within one pixel.
function outline(a){
 const edges=new Map();
 function edge(p,q){if(edges.has(p))edges.get(p).push(q);else edges.set(p,[q])}
 for(let p=N;p<size-N;p++)if(a[p]){
  if(!a[p-N])edge(p,p+1);if(!a[p+1])edge(p+1,p+1+N);
  if(!a[p+N])edge(p+1+N,p+N);if(!a[p-1])edge(p+N,p)
 }
 const paths=[];
 while(edges.size){
  const start=edges.keys().next().value,pts=[];let p=start;
  do{
   pts.push([p%N,Math.floor(p/N)]);
   const e=edges.get(p),q=e.pop();if(!e.length)edges.delete(p);p=q
  }while(p!==start);
  pts.push(pts[0]);
  function reduce(i,j){
   const [x,y]=pts[i],[X,Y]=pts[j],dx=X-x,dy=Y-y;
   let best=.45,mid=-1;
   for(let k=i+1;k<j;k++){
    const u=pts[k][0]-x,v=pts[k][1]-y,t=Math.min(1,Math.max(0,(u*dx+v*dy)/(dx*dx+dy*dy||1)));
    const d=(u-dx*t)**2+(v-dy*t)**2;
    if(d>best){best=d;mid=k}
   }
   if(mid<0)return [pts[i]];
   return reduce(i,mid).concat(reduce(mid,j))
  }
  const chain=reduce(0,pts.length-1);if(chain.length>=3)paths.push('M'+chain.join(' ')+'Z')
 }
 return '<svg xmlns="http://www.w3.org/2000/svg" width="2048" height="2048" viewBox="0 0 2048 2048"><path fill="'+red+'" fill-rule="evenodd" d="'+paths.join('')+'"/></svg>'
}
const symmetric=()=>state.letter===1||state.letter===3;
function reflectLeft(){
 const im=c.getImageData(0,0,N,N),p=new Uint32Array(im.data.buffer);
 for(let y=0;y<N;y++)for(let x=0;x<N/2;x++)p[y*N+N-1-x]=p[y*N+x];
 c.putImageData(im,0,0)
}

function draw(next){
 state=next;
 const {letter,link}=state;
 c.clearRect(0,0,N,N);c.fillStyle=c.strokeStyle=red;c.lineJoin=c.lineCap='round';
 c.save();c.translate(N/2,N/2);c.scale(2,2);wreath();glyph();if(!state.zhuan&&state.inlay&&letter<3&&!(state.seal&&letter!==1))inlay();c.restore();
 if(link&&symmetric()){
  // Anchor the two upper shoulders independently, before shortest-path repair.
  c.save();c.translate(N/2,N/2);c.scale(2,2);
  const shoulder=state.zhuan
   ? (letter===1?'M118 -211 Q115 -248 126 -272':'M130 -192 Q111 -242 126 -272')
   : (letter===1?'M118 -218 Q112 -247 126 -272':'M126 -192 Q112 -240 126 -272');
  mirror(()=>path(shoulder,8));
  c.restore()
 }
 if(symmetric())reflectLeft();
 const before=components(pixels(),link);
 if(link&&symmetric())reflectLeft();
 const after=link?components(pixels()):before;

 return {before,after}
}
function bridge(width,color){
 const a=pixels();
 let paired=true;
 for(let i=0;i<a.length;i++)if(a[i]!==a[i+N-1-2*(i%N)]){paired=false;break}
 c.save();c.strokeStyle=color;c.lineCap='round';
 const before=components(a,true,paired,width);
 c.restore();
 if(paired)reflectLeft();
 return {before,after:components(pixels(),false,false)}
}
return {draw,bridge,svg:()=>outline(pixels())}
}
return {create,options,sets}
})();
