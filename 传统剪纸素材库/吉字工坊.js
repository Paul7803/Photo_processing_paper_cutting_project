'use strict';
const $=id=>document.getElementById(id),canvas=document.querySelector('canvas');
const {options,sets,create}=window.paperGlyph;
const engine=create(canvas);
let state={letter:0,cut:1,flower:0,edge:1,link:true,inlay:true,sun:0,seal:false},historyStack=[];
function change(patch){
 const next={...state,...patch};if(JSON.stringify(next)===JSON.stringify(state))return;
 historyStack.push(state);state=next;render()
}
function buttons(id,names,chosen,action){
 const host=$(id);host.replaceChildren();
 names.forEach((name,i)=>{
  const b=document.createElement('button');b.textContent=name;b.setAttribute('aria-pressed',i===chosen);
  b.onclick=()=>action(i);host.append(b)
 })
}
function render(){
 if(window.parent!==window){try{sessionStorage.setItem('paper.glyph.v2',JSON.stringify(state))}catch{}}
 const {letter,cut,flower,edge,link}=state;
 const group=sets[letter],idx=group.findIndex(a=>a[1]===cut&&a[2]===flower&&a[3]===edge&&(letter!==4||a[4]===state.sun)&&state.inlay&&!(state.seal&&[0,2].includes(letter)));
 $('title').textContent=state.zhuan?'圆韵 · '+options.letter[letter]+' · '+options.flower[flower]:idx<0?(state.seal&&[0,2].includes(letter)?(letter===0?'篆意福':'团寿'):options.letter[letter])+' · '+options.flower[flower]+options.edge[edge]:group[idx][0];
 $('undo').disabled=!historyStack.length;$('link').checked=link;$('inlay').checked=state.inlay;
 $('variant').textContent=['梅花作点，田中生叶','双心入囍','长撇挂桃','心形喜窗','日字开窗'][letter];
 $('sunBox').hidden=letter!==4||!state.inlay;
 $('zhuan').checked=!!state.zhuan;
 $('sealBox').hidden=state.zhuan||![0,2].includes(letter);$('seal').checked=state.seal;
 $('sealName').textContent=letter===0?'弧顶篆意福':'团寿纹';
 $('inlay').parentElement.hidden=(state.zhuan&&letter!==4)||state.seal&&[0,2].includes(letter);
 for(const key in options)buttons(key+'s',options[key],state[key],i=>change({[key]:i}));
 buttons('sets',group.map(a=>a[0]),idx,i=>change({inlay:true,seal:false,sun:group[i][4]??state.sun,cut:group[i][1],flower:group[i][2],edge:group[i][3]}));
 const {before,after}=engine.draw(state);
 $('status').textContent=(link?'自动连接前 '+before+' 块 · ':'')+'当前 '+after+' 块'+(after===1?' · 预览已连通':' · 仍有分离部件');
 $('tip').textContent=state.zhuan?'圆韵采用圆转笔画，选缠枝可在长笔画中刻入花叶。':['福字保留田字四格，花枝从四面向内延伸。','左右两个喜字由中间长横相接，留意四个口的净空。','寿字的长撇穿过三横，可切换团寿纹。','沿中轴镜像补桥，保留左右对称。','日字可嵌花、蝶或吉字。关闭开窗可还原日字。'][letter]
}
$('zhuan').onchange=e=>change({zhuan:e.target.checked,seal:false});
$('seal').onchange=e=>change({seal:e.target.checked});
$('inlay').onchange=e=>change({inlay:e.target.checked});
$('link').onchange=e=>change({link:e.target.checked});
$('undo').onclick=()=>{if(historyStack.length){state=historyStack.pop();render()}};
function download(blob,ext){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);
 a.download=$('title').textContent+'-'+options.cut[state.cut]+'.'+ext;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
$('png').onclick=()=>canvas.toBlob(blob=>download(blob,'png'));
$('svg').onclick=()=>download(new Blob([engine.svg()],{type:'image/svg+xml'}),'svg');
window.paperDrawing=()=>({canvas,name:'吉字工坊 · '+$('title').textContent});
// Keep the last design in this tab when returning from the desktop.
if(window.parent!==window){
 try{
  const saved=JSON.parse(sessionStorage.getItem('paper.glyph.v2')||'null');
  if(saved&&Object.keys(state).every(key=>typeof state[key]==='boolean'
    ? typeof saved[key]==='boolean'
    : Number.isInteger(saved[key])&&options[key][saved[key]]!==undefined))state=saved
 }catch{}
}
const initial=Number(new URLSearchParams(location.search).get('id'))-113;
if(Number.isInteger(initial)&&initial>=0&&initial<15){
 const letter=Math.floor(initial/3),[,cut,flower,edge,sun=0]=sets[letter][initial%3];
 state={...state,letter,cut,flower,edge,sun}
}
render();
