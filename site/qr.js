/* Générateur de QR code minimal (mode octets, correction M, versions 1 à 10), sans dépendance.
   Utilisable dans le navigateur (window.QR) et dans Node (require('./qr.js')). */
(function(root){
"use strict";
var ECC=[-1,10,16,26,18,24,16,18,22,22,26],NB=[-1,1,1,1,2,2,4,4,4,5,5];
function rawMods(v){var r=(16*v+128)*v+64;if(v>=2){var n=Math.floor(v/7)+2;r-=(25*n-10)*n-55;if(v>=7)r-=36}return r}
function dataCw(v){return Math.floor(rawMods(v)/8)-ECC[v]*NB[v]}
function rsMul(x,y){var z=0;for(var i=7;i>=0;i--){z=(z<<1)^((z>>>7)*0x11D);z^=((y>>>i)&1)*x}return z}
function rsDiv(deg){var r=[],i,j,root=1;for(i=0;i<deg;i++)r.push(0);r[deg-1]=1;
  for(i=0;i<deg;i++){for(j=0;j<deg;j++){r[j]=rsMul(r[j],root);if(j+1<deg)r[j]^=r[j+1]}root=rsMul(root,2)}return r}
function rsRem(data,div){var r=div.map(function(){return 0});
  data.forEach(function(b){var f=b^r.shift();r.push(0);div.forEach(function(c,i){r[i]^=rsMul(c,f)})});return r}
function utf8(s){
  if(typeof TextEncoder!=="undefined")return Array.prototype.slice.call(new TextEncoder().encode(s));
  return Array.prototype.slice.call(Buffer.from(s,"utf8"))}
function make(text){
  var bytes=utf8(text),v,i,j,x,y;
  for(v=1;v<=10;v++){if(4+(v<10?8:16)+8*bytes.length<=dataCw(v)*8)break}
  if(v>10)throw new Error("Texte trop long pour le QR code");
  var bits=[];function put(val,n){for(var k=n-1;k>=0;k--)bits.push((val>>>k)&1)}
  put(4,4);put(bytes.length,v<10?8:16);bytes.forEach(function(b){put(b,8)});
  var cap=dataCw(v)*8;put(0,Math.min(4,cap-bits.length));while(bits.length%8)bits.push(0);
  var data=[];for(i=0;i<bits.length;i+=8){var b=0;for(j=0;j<8;j++)b=(b<<1)|bits[i+j];data.push(b)}
  for(var pad=0xEC;data.length<dataCw(v);pad^=0xEC^0x11)data.push(pad);
  /* blocs + correction d'erreur */
  var nb=NB[v],el=ECC[v],raw=Math.floor(rawMods(v)/8),ns=nb-raw%nb,sl=Math.floor(raw/nb),blocks=[],rs=rsDiv(el),k=0;
  for(i=0;i<nb;i++){var dat=data.slice(k,k+sl-el+(i<ns?0:1));k+=dat.length;var ecc=rsRem(dat,rs);if(i<ns)dat.push(0);blocks.push(dat.concat(ecc))}
  var cw=[];for(i=0;i<blocks[0].length;i++)blocks.forEach(function(bl,jj){if(i!=sl-el||jj>=ns)cw.push(bl[i])});
  /* matrice */
  var size=v*4+17,M=[],F=[];
  for(y=0;y<size;y++){M.push([]);F.push([]);for(x=0;x<size;x++){M[y].push(false);F[y].push(false)}}
  function setFn(x,y,d){M[y][x]=!!d;F[y][x]=true}
  for(i=0;i<size;i++){setFn(6,i,i%2==0);setFn(i,6,i%2==0)}
  function finder(cx,cy){for(var dy=-4;dy<=4;dy++)for(var dx=-4;dx<=4;dx++){var d=Math.max(Math.abs(dx),Math.abs(dy)),xx=cx+dx,yy=cy+dy;
    if(xx>=0&&xx<size&&yy>=0&&yy<size)setFn(xx,yy,d!=2&&d!=4)}}
  finder(3,3);finder(size-4,3);finder(3,size-4);
  var ap=[];if(v>1){var na=Math.floor(v/7)+2,step=Math.ceil((v*4+4)/(na*2-2))*2;ap=[6];for(var pos=size-7;ap.length<na;pos-=step)ap.splice(1,0,pos)}
  ap.forEach(function(cy,a){ap.forEach(function(cx,b){
    if((a==0&&b==0)||(a==0&&b==ap.length-1)||(a==ap.length-1&&b==0))return;
    for(var dy=-2;dy<=2;dy++)for(var dx=-2;dx<=2;dx++)setFn(cx+dx,cy+dy,Math.max(Math.abs(dx),Math.abs(dy))!=1)})});
  function fmt(mask){var d=mask,r=d;for(i=0;i<10;i++)r=(r<<1)^((r>>>9)*0x537);var bt=((d<<10)|r)^0x5412;
    function g(n){return((bt>>>n)&1)!=0}
    for(i=0;i<=5;i++)setFn(8,i,g(i));setFn(8,7,g(6));setFn(8,8,g(7));setFn(7,8,g(8));for(i=9;i<15;i++)setFn(14-i,8,g(i));
    for(i=0;i<8;i++)setFn(size-1-i,8,g(i));for(i=8;i<15;i++)setFn(8,size-15+i,g(i));setFn(8,size-8,true)}
  fmt(0);
  if(v>=7){var r2=v;for(i=0;i<12;i++)r2=(r2<<1)^((r2>>>11)*0x1F25);var vb=(v<<12)|r2;
    for(i=0;i<18;i++){var c=((vb>>>i)&1)!=0,a2=size-11+i%3,b2=Math.floor(i/3);setFn(a2,b2,c);setFn(b2,a2,c)}}
  /* données en zigzag */
  var bi=0;for(var right=size-1;right>=1;right-=2){if(right==6)right=5;
    for(var vert=0;vert<size;vert++)for(j=0;j<2;j++){x=right-j;var up=((right+1)&2)==0;y=up?size-1-vert:vert;
      if(!F[y][x]&&bi<cw.length*8){M[y][x]=((cw[bi>>>3]>>>(7-(bi&7)))&1)!=0;bi++}}}
  function mask(m){for(y=0;y<size;y++)for(x=0;x<size;x++){var inv;
    switch(m){case 0:inv=(x+y)%2==0;break;case 1:inv=y%2==0;break;case 2:inv=x%3==0;break;case 3:inv=(x+y)%3==0;break;
      case 4:inv=(Math.floor(x/3)+Math.floor(y/2))%2==0;break;case 5:inv=x*y%2+x*y%3==0;break;
      case 6:inv=(x*y%2+x*y%3)%2==0;break;default:inv=((x+y)%2+x*y%3)%2==0}
    if(!F[y][x]&&inv)M[y][x]=!M[y][x]}}
  function penalty(){var p=0,dark=0,a,b,run,line,t;
    for(a=0;a<size;a++){for(var dir=0;dir<2;dir++){run=0;line=[];
      for(b=0;b<size;b++){var c=dir?M[b][a]:M[a][b];line.push(c?1:0);if(b>0&&c==(dir?M[b-1][a]:M[a][b-1])){run++;if(run==5)p+=3;else if(run>5)p++}else run=1}
      t=line.join("");var q=0,s=-1;while((s=t.indexOf("10111010000",s+1))>=0)q++;s=-1;while((s=t.indexOf("00001011101",s+1))>=0)q++;p+=40*q}}
    for(y=0;y<size;y++)for(x=0;x<size;x++){if(M[y][x])dark++;if(x<size-1&&y<size-1&&M[y][x]==M[y][x+1]&&M[y][x]==M[y+1][x]&&M[y][x]==M[y+1][x+1])p+=3}
    var kk=Math.ceil(Math.abs(dark*100/(size*size)-50)/5)-1;if(kk>0)p+=10*kk;return p}
  var best=0,bp=1e9;for(var m=0;m<8;m++){mask(m);fmt(m);var pp=penalty();if(pp<bp){bp=pp;best=m}mask(m)}
  mask(best);fmt(best);
  return{size:size,version:v,get:function(x,y){return x>=0&&y>=0&&x<size&&y<size&&M[y][x]}}}
function svg(text,o){o=o||{};var q=make(text),b=o.border==null?4:o.border,n=q.size+2*b,d="",x,y;
  for(y=0;y<q.size;y++)for(x=0;x<q.size;x++)if(q.get(x,y))d+="M"+(x+b)+","+(y+b)+"h1v1h-1z";
  return'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+n+" "+n+'" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="100%" height="100%" fill="#fff"/><path d="'+d+'" fill="#000"/></svg>'}
function ansi(text,border){var q=make(text),b=border==null?2:border,out=[],x,y;
  function dk(x,y){return q.get(x-b,y-b)}
  for(y=-0;y<q.size+2*b;y+=2){var l="";for(x=0;x<q.size+2*b;x++)l+="\x1b["+(dk(x,y)?30:97)+";"+(dk(x,y+1)?40:107)+"m▀";out.push(l+"\x1b[0m")}
  return out.join("\n")}
var API={make:make,svg:svg,ansi:ansi};
if(typeof module!=="undefined"&&module.exports)module.exports=API;else root.QR=API;
})(typeof window!=="undefined"?window:this);
