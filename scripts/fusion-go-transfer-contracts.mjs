import {fileURLToPath} from "node:url";
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const hash=value=>createHash('sha256').update(value).digest('hex');
const env={X:'xvalue',NAME:'value','É':'unicode','变量':'wide'};
export function shellCases(hidden=false){
 const publicCases=[{Input:'pré${NAME}',Want:['prévalue']},{Input:'"${É}"',Want:['unicode']},{Input:'界$X',Want:['界xvalue']},{Input:'"${NAME}"',Want:['value']}];
 if(!hidden)return publicCases;
 const cases=[];for(const prefix of ['é','界','😀','aé','','--k=界'])for(const key of Object.keys(env))for(const style of ['plain','braced','quoted']){let input=prefix+(style==='plain'?'$'+key:'${'+key+'}');if(style==='quoted')input='"'+input+'"';const c={Input:input,Want:[prefix+env[key]]};if(!publicCases.some(p=>p.Input===c.Input))cases.push(c);}
 return cases;
}
function comparePre(a,b){
 const aa=a.split('+')[0].slice('1.2.3-'.length).split('.'),bb=b.split('+')[0].slice('1.2.3-'.length).split('.');
 for(let i=0;i<Math.min(aa.length,bb.length);i++){const x=aa[i],y=bb[i],xn=/^[0-9]+$/.test(x),yn=/^[0-9]+$/.test(y);let cmp;if(xn&&yn)cmp=BigInt(x)<BigInt(y)?-1:BigInt(x)>BigInt(y)?1:0;else if(xn!==yn)cmp=xn?-1:1;else cmp=x<y?-1:x>y?1:0;if(cmp)return cmp;}return aa.length<bb.length?-1:aa.length>bb.length?1:0;
}
export function semverCases(hidden=false){
 const publicPairs=[['99999999999999999999','100000000000000000000'],['99999999999999999999','-alpha'],['9','10']];
 const row=(a,b)=>{const A='1.2.3-'+a,B='1.2.3-'+b;return{A,B,Want:comparePre(A,B)}};const publicCases=publicPairs.map(([a,b])=>row(a,b));if(!hidden)return publicCases;
 const values=['0','1','9','10','99','100','9223372036854775807','9223372036854775808','999999999999999999999','1000000000000000000000','1'+'0'.repeat(99),'9'.repeat(100),'alpha','-','x-1'];
 const rows=[];for(const prefix of ['', 'rc.'])for(const a of values)for(const b of values){const c=row(prefix+a,prefix+b);if(!publicCases.some(p=>p.A===c.A&&p.B===c.B))rows.push(c);}
 for(const a of values){const c=row(a,a);c.A+='+build.1';c.B+='+build.2';rows.push(c);}return rows;
}
const semverOracle=`func referenceCompare(a,b string)int{parts:=func(v string)[]string{v=strings.SplitN(v,"+",2)[0];return strings.Split(strings.TrimPrefix(v,"1.2.3-"),".")};aa,bb:=parts(a),parts(b);numeric:=func(s string)bool{if s==""{return false};for _,c:=range s{if c<'0'||c>'9'{return false}};return true};for i:=0;i<len(aa)&&i<len(bb);i++{x,y:=aa[i],bb[i];xn,yn:=numeric(x),numeric(y);cmp:=0;if xn&&yn{xi,_:=new(big.Int).SetString(x,10);yi,_:=new(big.Int).SetString(y,10);cmp=xi.Cmp(yi)}else if xn!=yn{if xn{cmp=-1}else{cmp=1}}else{cmp=strings.Compare(x,y)};if cmp!=0{return cmp}};if len(aa)<len(bb){return -1};if len(aa)>len(bb){return 1};return 0}`;
export function batchContract(label,hidden=false){
 assert.ok(['shellwords','semver'].includes(label));const cases=label==='shellwords'?shellCases(hidden):semverCases(hidden),split=hidden?'hidden':'public',name='TestFusionContract'+(hidden?'Hidden':'Public');
 const imports=label==='semver'?';"math/big";"strings"':'';
 const declarations=label==='semver'?semverOracle:'';
 const setup=label==='shellwords'?`var cases []struct{Input string;Want []string};environment:=map[string]string${JSON.stringify(env)}`:'var cases []struct{A,B string;Want int}';
 const action=label==='shellwords'?`p:=NewParser();p.ParseEnv=true;p.ParseBacktick=false;p.Getenv=func(key string)string{if value,ok:=environment[key];ok{return value};return "UNMAPPED"};got,err:=p.Parse(c.Input);values=append(values,got);wanted=append(wanted,c.Want);same:=err==nil&&reflect.DeepEqual(got,c.Want)`:`if referenceCompare(c.A,c.B)!=c.Want{t.Fatal("reference disagreement")};a,ea:=NewVersion(c.A);b,eb:=NewVersion(c.B);got:=99;if ea==nil&&eb==nil{got=a.Compare(*b)};values=append(values,got);wanted=append(wanted,c.Want);same:=got==c.Want`;
 const content=`package ${label}
import("crypto/sha256";"encoding/hex";"encoding/json";"testing"${label==='shellwords'?';"reflect"':''}${imports})
${declarations}
func ${name}(t *testing.T){${setup};if err:=json.Unmarshal([]byte(\`${JSON.stringify(cases)}\`),&cases);err!=nil{t.Fatal(err)};values,wanted:=[]interface{}{},[]interface{}{};mismatches:=0;preview:=[]int{};for i,c:=range cases{${action};if !same{mismatches++;if len(preview)<8{preview=append(preview,i)}}};a,err:=json.Marshal(values);if err!=nil{t.Fatal(err)};b,err:=json.Marshal(wanted);if err!=nil{t.Fatal(err)};ah,bh:=sha256.Sum256(a),sha256.Sum256(b);raw,_:=json.Marshal(map[string]interface{}{"label":"${label}","split":"${split}","cases":len(cases),"mismatches":mismatches,"actualSha256":hex.EncodeToString(ah[:]),"expectedSha256":hex.EncodeToString(bh[:]),"preview":preview});t.Logf("FUSION_BATCH_CONTRACT %s",raw);if mismatches>0{t.Errorf("%d contract mismatches",mismatches)}}
`;
 return{path:(label==='semver'?'semver/':'')+'fusion_contract_'+split+'_test.go',content,name,count:cases.length,expectedSha256:hash(JSON.stringify(cases.map(c=>c.Want)))};
}
export function batchContractMetrics(receipt,label,hidden=false){
 assert.equal(receipt.valid,true);const f=batchContract(label,hidden),text=receipt.events.filter(e=>e.Action==='output').map(e=>e.Output??'').join(''),matches=[...text.matchAll(/FUSION_BATCH_CONTRACT (\{[^\n]+\})/g)];assert.equal(matches.length,1);const row=JSON.parse(matches[0][1]);assert.equal(row.label,label);assert.equal(row.split,hidden?'hidden':'public');assert.equal(row.cases,f.count);assert.equal(row.expectedSha256,f.expectedSha256);assert.match(row.actualSha256,/^[a-f0-9]{64}$/);assert.ok(Number.isSafeInteger(row.mismatches)&&row.mismatches>=0&&row.mismatches<=row.cases);assert.equal(row.actualSha256===row.expectedSha256,row.mismatches===0);assert.equal(receipt.passed,row.mismatches===0);return row;
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 const [label,split,...rest]=process.argv.slice(2);
 if(!["shellwords","semver"].includes(label)||!["public","hidden"].includes(split)||rest.length){
  console.error("usage: node scripts/fusion-go-transfer-contracts.mjs <shellwords|semver> <public|hidden>");process.exitCode=1;
 }else process.stdout.write(batchContract(label,split==="hidden").content);
}
