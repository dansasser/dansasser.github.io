(() => {
  const canvas = document.getElementById('ds-knot');
  const theme = matchMedia('(prefers-color-scheme: dark)');
  function sculpture(){
    const c = canvas.getContext('2d');
    if(!c) return;
    const {sin,cos,PI,hypot,min,max} = Math;
    const w = canvas.width, h = canvas.height;
    c.clearRect(0,0,w,h);
    const dark = theme.matches;
    const accent = [25, 79, 227];
    const ink = dark ? accent.map(x=>x*.54+115) : accent.map(x=>x*.85);
    const paper = dark ? [15,24,43] : [247,251,255];
    const blend = (a,b,t) => 'rgb('+a.map((x,i)=>Math.round(x*(1-t)+b[i]*t)).join(',')+')';
    const norm = v=>{const len=hypot(...v);return v.map(x=>x/len)};
    const cross=([a,b,c],[d,e,f])=>[b*f-c*e,c*d-a*f,a*e-b*d];
    const rot = -20 * PI / 180;
    const orient=([x,y,z])=>{
      const yy=y*cos(.43)-z*sin(.43), zz=y*sin(.43)+z*cos(.43);
      const xx=x*cos(-.13)+zz*sin(-.13);
      return [xx*cos(rot)-yy*sin(rot),xx*sin(rot)+yy*cos(rot),zz*cos(-.13)-x*sin(-.13)];
    };
    const rings=158, count=32;
    const mesh=[],faces=[];
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for(let i=0;i<rings;i++){
      const t=2*PI*i/rings;
      const center=[sin(t)+2*sin(2*t),cos(t)-2*cos(2*t),-1.12*sin(3*t)];
      const tangent=norm([cos(t)+4*cos(2*t),-sin(t)+4*sin(2*t),-3.36*cos(3*t)]);
      const u=norm(cross(tangent,[0,0,1])),v=cross(tangent,u);
      const ring=[];
      for(let j=0;j<count;j++){
        const a=2*PI*j/count+t;
        const n=u.map((x,k)=>x*cos(a)+v[k]*sin(a));
        const [x,y,z]=orient(center.map((x,k)=>x+n[k]*.72));
        left=min(x,left);right=max(x,right);bottom=max(y,bottom);top=min(y,top);
        const normal=orient(n);
        ring.push({x,y,z,normal});
      }
      mesh.push(ring);
    }
    const scale=min(w*.94/(right-left),h*.93/(bottom-top));
    for(const ring of mesh)for(const p of ring){
      p.x=w/2+(p.x-(right+left)/2)*scale;
      p.y=h/2+(p.y-(top+bottom)/2)*scale;
    }
    for(let i=0;i<rings;i++)for(let j=0;j<count;j++){
      const a=mesh[i],b=mesh[(i+1)%rings],k=(j+1)%count;
      const points=[a[j],b[j],b[k],a[k]];
      const z=points.reduce((sum,p)=>sum+p.z,0)/4;
      const n=norm([0,1,2].map(axis=>points.reduce((sum,p)=>sum+p.normal[axis],0)));
      if(n[2]<-.09)continue;
      faces.push({points,z,n});
    }
    faces.sort((a,b)=>a.z-b.z);
    c.lineJoin='round';
    for (const {points,n,z} of faces){
      const shade=min(.9,max(0,.48+.25*n[0]+.23*n[1]-.27*n[2]-.113*z));
      c.beginPath();
      c.moveTo(points[0].x,points[0].y);
      for(let j=1;j<4;j++)c.lineTo(points[j].x,points[j].y);
      c.closePath();
      c.fillStyle=blend(paper,ink,.04+shade*(dark ? .49 : .8));
      c.fill();
      c.strokeStyle=blend(ink,paper,.045+.16*(1-shade));
      c.lineWidth=1.95+shade*.47;
      c.stroke();
    }
  }
  sculpture();
  theme.addEventListener('change', sculpture);
})();
