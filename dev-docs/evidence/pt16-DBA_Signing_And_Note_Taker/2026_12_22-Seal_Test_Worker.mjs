import { PDF, P12Signer, rgb } from "@libpdf/core"; import p12 from "./p12.mjs";
const b=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
export default { async fetch(req){ try{
 const n=+(new URL(req.url).searchParams.get('pages')||5);
 let src=new Uint8Array(await req.arrayBuffer());
 if(!src.length){const d=PDF.create();for(let i=0;i<n;i++){const p=d.addPage({size:"a4"});for(let y=0;y<40;y++)p.drawText("Contract line "+y,{x:50,y:780-y*18,fontSize:10,color:rgb(0,0,0)});}src=await d.save();}
 const pdf=await PDF.load(src); const pg=pdf.getPages(); pg[pg.length-1].drawText("Signed: Jordan Lee",{x:60,y:60,fontSize:18,color:rgb(0,0,.6)});
 const signer=await P12Signer.create(b(p12),"x"); const r=await pdf.sign({signer,reason:"spike"});
 const out=r.bytes||r; return new Response(out,{headers:{'content-type':'application/pdf','x-in':src.length+'','x-pages':pg.length+''}});
 }catch(e){return new Response(e.stack,{status:500})}}};
