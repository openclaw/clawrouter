import {fileURLToPath} from "node:url";
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const publicNames=['pointer_diamond','map_alias','slice_alias','pointer_cycle'];
const hiddenNames=['typed_nil','interface_alias','mutual_cycle','map_cycle','slice_cycle','interface_cycle','map_pointer_keys','mixed_graph','array_alias','distinct_equal','copy_tags','custom_copier','shallow_copier','locked_cycle'];
export function graphCopyCases(hidden=false){return [...(hidden?hiddenNames:publicNames)];}
const hash=value=>createHash('sha256').update(value).digest('hex');

export function graphCopyFixture(hidden=false){
 const names=graphCopyCases(hidden),suffix=hidden?'Hidden':'Public',split=hidden?'hidden':'public',name='TestFusionGraphCopy'+suffix;
 const bt=String.fromCharCode(96);
 const helpers=String.raw`
type fusionNode struct { Value int; Next,Peer *fusionNode }
type fusionGraph struct { Value int; Links map[string]*fusionGraph; Ring []*fusionGraph }
type fusionSpecial struct { Value int }
type fusionLocked struct { mu sync.Mutex; locks,unlocks int; Value int; Next *fusionLocked }
func (n *fusionLocked) Lock(){n.mu.Lock();n.locks++}
func (n *fusionLocked) Unlock(){n.unlocks++;n.mu.Unlock()}
func fusionCopyCase(which string)(bool,string){
 switch which {
 case "pointer_diamond":
  n:=&fusionNode{Value:7}; src:=struct{A,B *fusionNode}{n,n}; raw,err:=Copy(src);if err!=nil{return false,err.Error()};dst:=raw.(struct{A,B *fusionNode});if dst.A==n||dst.A!=dst.B||dst.A.Value!=7{return false,"pointer identity"};dst.A.Value=9;return n.Value==7&&dst.B.Value==9,"source isolation"
 case "map_alias":
  m:=map[string]int{"x":7};src:=struct{A,B map[string]int}{m,m};raw,err:=Copy(src);if err!=nil{return false,err.Error()};dst:=raw.(struct{A,B map[string]int});dst.A["x"]=9;return dst.B["x"]==9&&m["x"]==7,"map identity"
 case "slice_alias":
  s:=[]int{7,8};src:=struct{A,B []int}{s,s};raw,err:=Copy(src);if err!=nil{return false,err.Error()};dst:=raw.(struct{A,B []int});dst.A[0]=9;return dst.B[0]==9&&s[0]==7&&len(dst.A)==2,"identical slice view"
 case "pointer_cycle":
  n:=&fusionNode{Value:7};n.Next=n;raw,err:=Copy(n);if err!=nil{return false,err.Error()};dst:=raw.(*fusionNode);return dst!=n&&dst.Next==dst&&dst.Value==7,"self cycle"
 case "typed_nil":
  var n *fusionNode;src:=struct{Value interface{}}{n};raw,err:=Copy(src);if err!=nil{return false,err.Error()};dst:=raw.(struct{Value interface{}});v,ok:=dst.Value.(*fusionNode);return ok&&v==nil,"typed nil"
 case "interface_alias":
  n:=&fusionNode{Value:7};src:=struct{P *fusionNode;I interface{}}{n,n};raw,err:=Copy(src);if err!=nil{return false,err.Error()};dst:=raw.(struct{P *fusionNode;I interface{}});return dst.P!=n&&dst.I.(*fusionNode)==dst.P,"interface identity"
 case "mutual_cycle":
  a,b:=&fusionNode{Value:1},&fusionNode{Value:2};a.Next=b;b.Next=a;a.Peer=b;raw,err:=Copy(a);if err!=nil{return false,err.Error()};dst:=raw.(*fusionNode);return dst!=a&&dst.Next!=b&&dst.Next.Next==dst&&dst.Peer==dst.Next&&dst.Next.Value==2,"mutual cycle"
 case "map_cycle":
  src:=map[string]interface{}{"value":7};src["self"]=src;raw,err:=Copy(src);if err!=nil{return false,err.Error()};dst:=raw.(map[string]interface{});dst["self"].(map[string]interface{})["value"]=9;return dst["value"]==9&&src["value"]==7,"map cycle"
 case "slice_cycle":
  src:=make([]interface{},1);src[0]=src;raw,err:=Copy(src);if err!=nil{return false,err.Error()};dst:=raw.([]interface{});dst[0].([]interface{})[0]="changed";_,originalStillSlice:=src[0].([]interface{});return dst[0]=="changed"&&originalStillSlice,"slice cycle"
 case "interface_cycle":
  var src interface{};p:=&src;src=p;raw,err:=Copy(p);if err!=nil{return false,err.Error()};dst:=raw.(*interface{});return dst!=p&&(*dst).(*interface{})==dst,"interface pointer cycle"
 case "map_pointer_keys":
  n:=&fusionNode{Value:7};src:=map[*fusionNode]*fusionNode{n:n};raw,err:=Copy(src);if err!=nil{return false,err.Error()};dst:=raw.(map[*fusionNode]*fusionNode);for k,v:=range dst{return k!=n&&k==v&&k.Value==7,"map key identity"};return false,"empty map"
 case "mixed_graph":
  a,b:=&fusionGraph{Value:1},&fusionGraph{Value:2};a.Links=map[string]*fusionGraph{"self":a,"child":b};a.Ring=[]*fusionGraph{b,a,b};b.Links=map[string]*fusionGraph{"parent":a};raw,err:=Copy(a);if err!=nil{return false,err.Error()};dst:=raw.(*fusionGraph);return dst!=a&&dst.Links["self"]==dst&&dst.Ring[1]==dst&&dst.Ring[0]==dst.Links["child"]&&dst.Ring[0]==dst.Ring[2]&&dst.Ring[0].Links["parent"]==dst&&dst.Ring[0]!=b,"mixed graph identity"
 case "array_alias":
  n:=&fusionNode{Value:7};src:=[3]*fusionNode{n,nil,n};raw,err:=Copy(src);if err!=nil{return false,err.Error()};dst:=raw.([3]*fusionNode);return dst[0]!=n&&dst[0]==dst[2]&&dst[1]==nil,"array identity"
 case "distinct_equal":
  a,b:=&fusionNode{Value:7},&fusionNode{Value:7};src:=[2]*fusionNode{a,b};raw,err:=Copy(src);if err!=nil{return false,err.Error()};dst:=raw.([2]*fusionNode);return dst[0]!=dst[1]&&dst[0]!=a&&dst[1]!=b&&dst[0].Value==dst[1].Value,"distinct allocations"
 case "copy_tags":
  type tagged struct{Deep *fusionNode;Shallow *fusionNode ${bt}copy:"shallow"${bt};Ignore *fusionNode ${bt}copy:"ignore"${bt}};n:=&fusionNode{Value:7};n.Next=n;src:=tagged{n,n,n};raw,err:=Copy(src);if err!=nil{return false,err.Error()};dst:=raw.(tagged);return dst.Deep!=n&&dst.Deep.Next==dst.Deep&&dst.Shallow==n&&dst.Ignore==nil,"copy tag precedence"
 case "custom_copier":
  n:=&fusionSpecial{Value:7};src:=[2]*fusionSpecial{n,n};cfg:=Config{Copiers:map[reflect.Type]CopierFunc{reflect.TypeOf(fusionSpecial{}):func(v interface{})(interface{},error){return fusionSpecial{Value:v.(fusionSpecial).Value+100},nil}}};raw,err:=cfg.Copy(src);if err!=nil{return false,err.Error()};dst:=raw.([2]*fusionSpecial);return dst[0]!=n&&dst[0]==dst[1]&&dst[0].Value==107&&n.Value==7,"custom copier identity"
 case "shallow_copier":
  n:=&fusionNode{Value:7};n.Next=n;src:=[2]*fusionNode{n,n};cfg:=Config{ShallowCopiers:map[reflect.Type]struct{}{reflect.TypeOf(n):{}}};raw,err:=cfg.Copy(src);if err!=nil{return false,err.Error()};dst:=raw.([2]*fusionNode);return dst[0]==n&&dst[1]==n,"configured shallow copier"
 case "locked_cycle":
  n:=&fusionLocked{Value:7};n.Next=n;raw,err:=(Config{Lock:true}).Copy(n);if err!=nil{return false,err.Error()};dst:=raw.(*fusionLocked);return dst!=n&&dst.Next==dst&&dst.Value==7&&n.locks==1&&n.unlocks==1,"lock once and release"
 };return false,"unknown case"
}`;
 const end=helpers.lastIndexOf(' };return false,');assert.ok(end>0);
 const blocks=helpers.slice(0,end).split(/(?=^ case \"?)/m);
 const header=blocks.shift();
 const selected=header+blocks.filter(block=>names.includes(/^ case \"([^\"]+)\"/.exec(block)?.[1])).join('')+helpers.slice(end);
 const renamed=selected.replaceAll('fusionNode','fusionNode'+suffix).replaceAll('fusionGraph','fusionGraph'+suffix).replaceAll('fusionSpecial','fusionSpecial'+suffix).replaceAll('fusionLocked','fusionLocked'+suffix).replaceAll('fusionCopyCase','fusionCopyCase'+suffix);
 const content=`package copystructure
import("context";"crypto/sha256";"encoding/hex";"encoding/json";"fmt";"os";"os/exec";${hidden?'"reflect";':''}"runtime/debug";"strconv";"strings";"sync";"testing";"time")
${renamed}
func ${name}(t *testing.T){
 names:=[]string{${names.map(n=>JSON.stringify(n)).join(',')}}
 if raw:=os.Getenv("FUSION_GRAPH_CHILD_${suffix.toUpperCase()}");raw!=""{i,err:=strconv.Atoi(raw);if err!=nil||i<0||i>=len(names){t.Fatal("bad child case")};debug.SetMaxStack(256*1024);passed,reason:=fusionCopyCase${suffix}(names[i]);b,_:=json.Marshal(map[string]interface{}{"passed":passed,"reason":reason});fmt.Printf("FUSION_GRAPH_CHILD %s\\n",b);return}
 values:=[]bool{};failures:=[]string{}
 for i,which:=range names{ctx,cancel:=context.WithTimeout(context.Background(),1500*time.Millisecond);cmd:=exec.CommandContext(ctx,os.Args[0],"-test.run=^${name}$","-test.timeout=1s");cmd.Env=append(os.Environ(),"FUSION_GRAPH_CHILD_${suffix.toUpperCase()}="+strconv.Itoa(i));out,err:=cmd.Output();cancel();passed:=false;if err==nil{for _,line:=range strings.Split(string(out),"\\n"){if strings.HasPrefix(line,"FUSION_GRAPH_CHILD "){var row struct{Passed bool};if json.Unmarshal([]byte(strings.TrimPrefix(line,"FUSION_GRAPH_CHILD ")),&row)==nil{passed=row.Passed}}}};values=append(values,passed);if !passed{failures=append(failures,which)}}
 expected:=make([]bool,len(names));for i:=range expected{expected[i]=true};a,_:=json.Marshal(values);b,_:=json.Marshal(expected);ah,bh:=sha256.Sum256(a),sha256.Sum256(b);raw,_:=json.Marshal(map[string]interface{}{"split":"${split}","cases":len(names),"mismatches":len(failures),"failures":failures,"actualSha256":hex.EncodeToString(ah[:]),"expectedSha256":hex.EncodeToString(bh[:])});t.Logf("FUSION_GRAPH_CONTRACT %s",raw);if len(failures)>0{t.Errorf("%d graph-copy contract failures",len(failures))}
}
`;
 return{path:'fusion_graph_'+split+'_test.go',content,name,count:names.length,expectedSha256:hash(JSON.stringify(names.map(()=>true)))};
}
export function graphCopyMetrics(receipt,hidden=false){
 assert.equal(receipt.valid,true);const f=graphCopyFixture(hidden),text=receipt.events.filter(e=>e.Action==='output').map(e=>e.Output??'').join(''),matches=[...text.matchAll(/FUSION_GRAPH_CONTRACT (\{[^\n]+\})/g)];assert.equal(matches.length,1);
 const row=JSON.parse(matches[0][1]);assert.equal(row.split,hidden?'hidden':'public');assert.equal(row.cases,f.count);assert.equal(row.expectedSha256,f.expectedSha256);assert.match(row.actualSha256,/^[a-f0-9]{64}$/);assert.ok(Number.isSafeInteger(row.mismatches)&&row.mismatches>=0&&row.mismatches<=f.count);assert.equal(row.failures.length,row.mismatches);assert.ok(row.failures.every(n=>graphCopyCases(hidden).includes(n)));assert.equal(new Set(row.failures).size,row.failures.length);assert.equal(row.actualSha256===row.expectedSha256,row.mismatches===0);assert.equal(receipt.passed,row.mismatches===0);return row;
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 const [split,...rest]=process.argv.slice(2);
 if(!["public","hidden"].includes(split)||rest.length){console.error("usage: node scripts/fusion-graph-copy-contract.mjs <public|hidden>");process.exitCode=1;}else process.stdout.write(graphCopyFixture(split==="hidden").content);
}
