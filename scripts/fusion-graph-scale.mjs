import {readFileSync,statSync} from "node:fs";
import {fileURLToPath} from "node:url";
import assert from 'node:assert/strict';

export const graphScaleSizes=[256,512,1024,2048,4096];
export const graphScaleFixture={path:'fusion_graph_scale_test.go',name:'TestFusionGraphScale',content:`package copystructure
import("encoding/json";"runtime";"sort";"testing";"time")
type fusionScaleNode struct{Value int}
func TestFusionGraphScale(t *testing.T){
 rows:=[]map[string]interface{}{}
 for _,size:=range []int{256,512,1024,2048,4096}{
  nodes:=make([]*fusionScaleNode,size);src:=make([]*fusionScaleNode,2*size);for i:=range nodes{nodes[i]=&fusionScaleNode{Value:i};src[2*i]=nodes[i];src[2*i+1]=nodes[i]}
  sourceOK:=func(){for i,n:=range nodes{if src[2*i]!=n||src[2*i+1]!=n||n.Value!=i{t.Fatal("source modified")}}}
  check:=func(raw interface{},err error){if err!=nil{t.Fatal(err)};dst,ok:=raw.([]*fusionScaleNode);if !ok||len(dst)!=len(src){t.Fatal("copy shape")};for i:=range nodes{if dst[2*i]==nil||dst[2*i]==src[2*i]||dst[2*i]!=dst[2*i+1]||dst[2*i].Value!=i{t.Fatal("copy topology")}}}
  sourceOK();raw,err:=Copy(src);sourceOK();check(raw,err);samples:=[]int64{}
  for repeat:=0;repeat<3;repeat++{sourceOK();runtime.GC();started:=time.Now();raw,err=Copy(src);elapsed:=time.Since(started).Nanoseconds();sourceOK();check(raw,err);samples=append(samples,elapsed)}
  sorted:=append([]int64{},samples...);sort.Slice(sorted,func(i,j int)bool{return sorted[i]<sorted[j]});rows=append(rows,map[string]interface{}{"size":size,"samplesNs":samples,"medianNs":sorted[1]})
 }
 raw,_:=json.Marshal(map[string]interface{}{"samplesPerSize":3,"copiesPerSize":4,"topology":"distinct nodes, two references per node","rows":rows});t.Logf("FUSION_GRAPH_SCALE %s",raw)
}
`};
export function graphScaleMetrics(receipt){
 assert.equal(receipt.valid,true);assert.equal(receipt.passed,true);const output=receipt.events.filter(e=>e.Action==='output').map(e=>e.Output??'').join(''),matches=[...output.matchAll(/FUSION_GRAPH_SCALE (\{[^\n]+\})/g)];assert.equal(matches.length,1);const value=JSON.parse(matches[0][1]);assert.equal(value.samplesPerSize,3);assert.equal(value.copiesPerSize,4);assert.equal(value.topology,'distinct nodes, two references per node');assert.deepEqual(value.rows.map(r=>r.size),graphScaleSizes);
 for(const row of value.rows){assert.equal(row.samplesNs.length,3);assert.ok(row.samplesNs.every(n=>Number.isSafeInteger(n)&&n>0));assert.equal(row.medianNs,[...row.samplesNs].sort((a,b)=>a-b)[1]);}return value;
}
export function graphScaleGate(before,optimized,after){
 for(const value of [before,optimized,after])assert.deepEqual(value.rows.map(r=>r.size),graphScaleSizes);
 const rows=graphScaleSizes.map((size,i)=>{const a=before.rows[i].medianNs,b=after.rows[i].medianNs,n=optimized.rows[i].medianNs;assert.ok([a,b,n].every(v=>Number.isSafeInteger(v)&&v>0));return{size,oldBeforeNs:a,oldAfterNs:b,optimizedNs:n,speedup:Math.min(a,b)/n,bracketRatio:Math.max(a,b)/Math.min(a,b)};});
 const largest=rows.at(-1),growth=largest.optimizedNs/rows.find(r=>r.size===1024).optimizedNs;
 return{rows,growth1024to4096:growth,qualified:largest.speedup>=2&&growth<=8&&largest.bracketRatio<=2};
}

export function graphRepairGate(before,candidate,after,lineageCostMicros,strongCostMicros){
 assert.ok(Number.isSafeInteger(lineageCostMicros)&&lineageCostMicros>=0,'invalid workflow cost');
 assert.ok(Number.isSafeInteger(strongCostMicros)&&strongCostMicros>0,'invalid control cost');
 for(const value of [before,candidate,after])assert.deepEqual(value.rows.map(r=>r.size),graphScaleSizes);
 const rows=graphScaleSizes.map((size,i)=>{const a=before.rows[i].medianNs,b=after.rows[i].medianNs,n=candidate.rows[i].medianNs;assert.ok([a,b,n].every(v=>Number.isSafeInteger(v)&&v>0));return{size,strongBeforeNs:a,strongAfterNs:b,candidateNs:n,slowdown:n/Math.min(a,b),bracketRatio:Math.max(a,b)/Math.min(a,b)};});
 const largest=rows.at(-1),growth=largest.candidateNs/rows.find(r=>r.size===1024).candidateNs;
 return{rows,growth1024to4096:growth,costRatio:lineageCostMicros/strongCostMicros,qualified:largest.slowdown<=2&&growth<=8&&largest.bracketRatio<=2&&lineageCostMicros<=strongCostMicros/2};
}

export function graphScaleInput(text){
 let parsed;
 try{parsed=JSON.parse(text);}catch(error){if(!(error instanceof SyntaxError))throw error;}
 if(parsed!==undefined)return graphScaleMetrics(parsed);
 const events=text.trim().split('\n').map(line=>JSON.parse(line));
 const packages=new Set(events.map(e=>e.Package).filter(Boolean));assert.equal(packages.size,1,'expected one Go package');
 assert.ok(events.every(e=>!e.Test||e.Test===graphScaleFixture.name),'unexpected Go test');
 assert.equal(events.filter(e=>e.Action==='run'&&e.Test===graphScaleFixture.name).length,1);
 assert.equal(events.filter(e=>e.Action==='pass'&&e.Test===graphScaleFixture.name).length,1);
 assert.equal(events.filter(e=>e.Action==='pass'&&!e.Test).length,1);
 assert.ok(!events.some(e=>['fail','skip'].includes(e.Action)));
 return graphScaleMetrics({valid:true,passed:true,events});
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 const [mode,...paths]=process.argv.slice(2);
 if(mode==="fixture"&&paths.length===0)process.stdout.write(graphScaleFixture.content);
 else if(mode==="compare"&&paths.length===3){const values=paths.map(path=>{assert.ok(statSync(path).size<=2*1024*1024,"receipt too large");return graphScaleInput(readFileSync(path,"utf8"));});process.stdout.write(JSON.stringify(graphScaleGate(...values),null,2)+"\n");}
 else if(mode==="compare-repair"&&paths.length===5){const values=paths.slice(0,3).map(path=>{assert.ok(statSync(path).size<=2*1024*1024,"receipt too large");return graphScaleInput(readFileSync(path,"utf8"));});assert.ok(paths.slice(3).every(value=>/^(0|[1-9][0-9]*)$/.test(value)),'costs must be integer microdollars');process.stdout.write(JSON.stringify(graphRepairGate(...values,...paths.slice(3).map(Number)),null,2)+"\n");}
 else{console.error("usage: node scripts/fusion-graph-scale.mjs fixture | compare <old-before.json> <optimized.json> <old-after.json> | compare-repair <control-before.json> <candidate.json> <control-after.json> <workflow-microdollars> <control-microdollars>");process.exitCode=1;}
}
