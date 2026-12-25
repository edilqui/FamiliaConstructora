// Firestore simulado en memoria para las pruebas: nunca se conecta a la base real
/* eslint-disable */
export class Ts{constructor(public d:Date){} toDate(){return this.d}}
const conv=(v:any):any=>v instanceof Date?new Ts(v):v&&v.__ts?new Ts(new Date()):v;
const clean=(o:any)=>Object.fromEntries(Object.entries(o).filter(([,v]:any)=>{if(v===undefined)throw new Error('undefined');return !(v&&v.__del)}).map(([k,v])=>[k,conv(v)]));
export const store:any={};export const ctl:any={hang:false,fail:false};const subs:any[]=[];let n=0;
const col=(c:string)=>(store[c]??={});
const fire=()=>subs.forEach(s=>s());
const server=()=>ctl.fail?Promise.reject(new Error('permission-denied')):ctl.hang?new Promise<void>(()=>{}):Promise.resolve();
export const getFirestore=()=>({});export const enableIndexedDbPersistence=()=>Promise.resolve();
export const collection=(_:any,p:string)=>({p});export const query=(c:any,...w:any[])=>({...c,w:w.filter(x=>x?.f)});export const orderBy=()=>0,limit=()=>0,where=(f:string,op:string,v:any)=>({f,op,v});
export const doc=(a:any,p?:string,id?:string)=>a.p?{p:a.p,id:p??'new'+(++n)}:{p,id};
export const serverTimestamp=()=>({__ts:1}),deleteField=()=>({__del:1}),arrayUnion=(x:any)=>[x];
const snap=(p:string,id:string)=>({id,ref:{p,id},exists:()=>!!col(p)[id],data:()=>col(p)[id]});
const val=(x:any)=>x?.toDate?x.toDate().getTime():x instanceof Date?x.getTime():x;const all=(p:string,w:any[]=[])=>{const docs=Object.keys(col(p)).filter(i=>w.every(({f,op,v})=>{const a=val(col(p)[i][f]),b=val(v);return op==="=="?a===b:op==="<"?a<b:a>=b})).map(i=>snap(p,i));return{docs,empty:!docs.length,size:docs.length,metadata:{fromCache:false},forEach:(f:any)=>docs.forEach(f)}};
const set=(r:any,d:any)=>{col(r.p)[r.id]=clean(d)};const upd=(r:any,d:any)=>{if(Object.values(d).includes(undefined))throw new Error("undefined en update");const x={...col(r.p)[r.id]};for(const[k,v]of Object.entries(d) as any){if(v?.__del)delete x[k];else x[k]=conv(v)}col(r.p)[r.id]=x};
const del=(r:any)=>{delete col(r.p)[r.id]};
const w=(f:any)=>(...a:any[])=>{if(!ctl.fail){f(...a);fire()}return server()};
export const setDoc=w(set),updateDoc=w(upd),deleteDoc=w(del);export const addDoc=async(c:any,d:any)=>{const r=doc(c);await setDoc(r,d);return r};
export const getDoc=async(r:any)=>snap(r.p,r.id);export const getDocFromCache=getDoc;export const getDocs=async(c:any)=>all(c.p,c.w);
export const onSnapshot=(c:any,...a:any[])=>{const cb=a.find(x=>typeof x==='function');const f=()=>cb(all(c.p,c.w));subs.push(f);setTimeout(f,0);return()=>{subs.splice(subs.indexOf(f),1)}};
export const writeBatch=()=>{const ops:any[]=[];return{set:(r:any,d:any)=>ops.push(()=>set(r,d)),update:(r:any,d:any)=>ops.push(()=>upd(r,d)),delete:(r:any)=>ops.push(()=>del(r)),commit:()=>{if(!ctl.fail){ops.forEach(o=>o());fire()}return server()}}};
export const runTransaction=async()=>{};export class Timestamp{};export const increment=(n:number)=>n;
