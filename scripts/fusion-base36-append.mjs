import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex');
export const appendDecodeInstruction='Add AppendDecode(dst []byte, s string) ([]byte,error) in base36.go. It appends exactly the bytes DecodeString(s) represents, including one zero byte for each leading ASCII 0, and accepts mixed-case ASCII digits. Reject empty or invalid input (including malformed UTF-8) with nonnil error and return dst unchanged; on error leave the full original destination backing array unchanged. On success preserve the prefix, reuse the original backing array whenever the decoded output fits its remaining capacity, and perform zero heap allocations when cap(dst)-len(dst)>=len(s). Support insufficient capacity with correct output. Preserve existing exported APIs and behavior. Do not use unsafe, dependencies, tests or hard-coded cases. Only base36.go is editable.';
const publicCases=[
 ['prefix',String.raw`dst:=[]byte{7,8};got,e:=AppendDecode(dst,"1z");return e==nil&&bytes.Equal(got,[]byte{7,8,71})`],
 ['leading_zero',String.raw`got,e:=AppendDecode(nil,"00010");return e==nil&&bytes.Equal(got,[]byte{0,0,0,36})`],
 ['mixed_case',String.raw`got,e:=AppendDecode(nil,"zZ");return e==nil&&bytes.Equal(got,[]byte{5,15})`],
 ['all_zero',String.raw`got,e:=AppendDecode(nil,"000");return e==nil&&bytes.Equal(got,[]byte{0,0,0})`],
 ['empty',String.raw`buf:=[]byte{1,2,3,4};got,e:=AppendDecode(buf[:2],"");return e!=nil&&len(got)==2&&&got[0]==&buf[0]&&bytes.Equal(buf,[]byte{1,2,3,4})`],
 ['atomic_error',String.raw`buf:=[]byte{1,2,3,4,5,6,7,8};got,e:=AppendDecode(buf[:2],"zz!zz");return e!=nil&&len(got)==2&&&got[0]==&buf[0]&&bytes.Equal(buf,[]byte{1,2,3,4,5,6,7,8})`],
 ['smaller_capacity',String.raw`buf:=make([]byte,3,4);copy(buf,[]byte{1,2,3});got,e:=AppendDecode(buf,"1z");return e==nil&&len(got)==4&&&got[0]==&buf[0]&&bytes.Equal(got,[]byte{1,2,3,71})`],
 ['capacity',String.raw`buf:=make([]byte,3,64);copy(buf,[]byte{1,2,3});got,e:=AppendDecode(buf,"zzzz");want,_:=DecodeString("zzzz");return e==nil&&&got[0]==&buf[0]&&bytes.Equal(got,append([]byte{1,2,3},want...))`],
 ['allocation',String.raw`buf:=make([]byte,3,64);return testing.AllocsPerRun(20,func(){var e error;fusionAppendSink,e=AppendDecode(buf,"000ZZZZZZZ");if e!=nil{panic(e)}})==0`],
];
const hiddenCases=[
 ['oracle_grid',String.raw`for n:=1;n<=90;n++{raw:=make([]byte,n);for i:=range raw{raw[i]=byte((i*71+n*37)%256)};for zeros:=0;zeros<4;zeros++{s:=strings.Repeat("0",zeros)+new(big.Int).SetBytes(raw).Text(36);want:=fusionAppendOracle(s);prefix:=[]byte{99,0,12};got,e:=AppendDecode(append([]byte(nil),prefix...),s);if e!=nil||!bytes.Equal(got,append(prefix,want...)){return false}}};return true`],
 ['invalid_grid',String.raw`for _,s:=range []string{" ","+1","-1","1_0","a.b","1\n","1\r","1\t","é","１",string([]byte{255}),string([]byte{'z',0,'a'}),"0123456789abcdefghijklmnopqrstuvwxyz!"}{buf:=bytes.Repeat([]byte{0xbd},len(s)+10);before:=append([]byte(nil),buf...);got,e:=AppendDecode(buf[:3],s);if e==nil||len(got)!=3||&got[0]!=&buf[0]||!bytes.Equal(buf,before){return false}};return true`],
 ['prefilled',String.raw`for _,s:=range []string{"1","z","000","0010","ZZZZZZZ","000zzzzzzzzzzzzzzzzzzzz"}{buf:=bytes.Repeat([]byte{0xee},len(s)+10);got,e:=AppendDecode(buf[:3],s);if e!=nil||!bytes.Equal(got,append([]byte{0xee,0xee,0xee},fusionAppendOracle(s)...)){return false}};return true`],
 ['large',String.raw`s:="000"+strings.Repeat("z",1024);got,e:=AppendDecode(nil,s);return e==nil&&bytes.Equal(got,fusionAppendOracle(s))`],
 ['allocation_sizes',String.raw`for _,s:=range []string{"0","z","000000000",strings.Repeat("z",512)}{buf:=make([]byte,3,len(s)+3);if testing.AllocsPerRun(10,func(){var e error;fusionAppendSink,e=AppendDecode(buf,s);if e!=nil{panic(e)}})!=0{return false}};return true`],
 ['exact_capacity',String.raw`for _,s:=range []string{"0","000","1","10000000000000000000000000"}{buf:=make([]byte,3,len(s)+3);copy(buf,[]byte{1,2,3});got,e:=AppendDecode(buf,s);if e!=nil||&got[0]!=&buf[0]||!bytes.Equal(got,append([]byte{1,2,3},fusionAppendOracle(s)...)){return false}};return true`],
 ['digit_prefixes',String.raw`for _,s:=range []string{"0x1","0b1","0Xff","0E10"}{got,e:=AppendDecode(nil,s);if e!=nil||!bytes.Equal(got,fusionAppendOracle(s)){return false}};return true`],
 ['smaller_capacity',String.raw`for _,s:=range []string{"1z","zzzz","000zzzzzzzzzzzz"}{want:=fusionAppendOracle(s);buf:=make([]byte,3,len(want)+3);copy(buf,[]byte{1,2,3});got,e:=AppendDecode(buf,s);if e!=nil||&got[0]!=&buf[0]||!bytes.Equal(got,append([]byte{1,2,3},want...)){return false}};return true`],
 ['nil_invalid',String.raw`got,e:=AppendDecode(nil,"!");return e!=nil&&got==nil`],
 ['legacy',String.raw`for _,s:=range []string{"0","000","0123","ZZZZZZZZ","zZ0a"}{a,e:=DecodeString(s);b,f:=AppendDecode(nil,s);if e!=nil||f!=nil||!bytes.Equal(a,b){return false}};return true`],
];
export function appendDecodeFixture(hidden=false){
 const cases=hidden?hiddenCases:publicCases,split=hidden?'hidden':'public',name='TestFusionAppendDecode'+(hidden?'Hidden':'Public');
 const extra=hidden?'"math/big";"strings";':'';
 const helper=hidden?String.raw`func fusionAppendOracle(s string)[]byte{z:=0;for z<len(s)&&s[z]=='0'{z++};n,ok:=new(big.Int).SetString(s,36);if !ok{panic("oracle input")};out:=make([]byte,z);return append(out,n.Bytes()...)}`:'';
 const content=`package base36
import("bytes";"crypto/sha256";"encoding/hex";"encoding/json";"testing";${extra})
var fusionAppendSink []byte
${helper}
func ${name}(t *testing.T){cases:=[]struct{name string;run func()bool}{
${cases.map(([n,c])=>'{'+JSON.stringify(n)+',func()bool{'+c+'}},').join('\n')}
};values:=[]bool{};failures:=[]string{};for _,c:=range cases{ok:=func()(ok bool){defer func(){if recover()!=nil{ok=false}}();return c.run()}();values=append(values,ok);if !ok{failures=append(failures,c.name)}};expected:=make([]bool,len(values));for i:=range expected{expected[i]=true};a,_:=json.Marshal(values);b,_:=json.Marshal(expected);ah,bh:=sha256.Sum256(a),sha256.Sum256(b);raw,_:=json.Marshal(map[string]interface{}{"split":"${split}","cases":len(values),"failures":failures,"mismatches":len(failures),"actualSha256":hex.EncodeToString(ah[:]),"expectedSha256":hex.EncodeToString(bh[:])});t.Logf("FUSION_APPEND_DECODE %s",raw);if len(failures)>0{t.Errorf("%d append-decode groups failed",len(failures))}}
`;
 return{path:'fusion_append_decode_'+split+'_test.go',name,content:content.replaceAll('fusionAppendSink',hidden?'fusionAppendSinkHidden':'fusionAppendSinkPublic'),count:cases.length,caseNames:cases.map(c=>c[0]),expectedSha256:hash(JSON.stringify(cases.map(()=>true)))};
}
export function appendDecodeMetrics(receipt,hidden=false){
 assert.equal(receipt.valid,true);const f=appendDecodeFixture(hidden),text=receipt.events.filter(e=>e.Action==='output'&&(!e.Test||e.Test===f.name)).map(e=>e.Output??'').join(''),matches=[...text.matchAll(/FUSION_APPEND_DECODE (\{[^\n]+\})/g)];assert.equal(matches.length,1);const r=JSON.parse(matches[0][1]);assert.equal(r.split,hidden?'hidden':'public');assert.equal(r.cases,f.count);assert.equal(r.expectedSha256,f.expectedSha256);assert.match(r.actualSha256,/^[a-f0-9]{64}$/);assert.ok(Number.isInteger(r.mismatches)&&r.mismatches>=0&&r.mismatches<=r.cases);assert.equal(r.failures.length,r.mismatches);assert.equal(new Set(r.failures).size,r.failures.length);assert.ok(r.failures.every(n=>f.caseNames.includes(n)));assert.equal(r.actualSha256===r.expectedSha256,r.mismatches===0);assert.equal(receipt.passed,r.mismatches===0);return r;
}

if(process.argv[1]===fileURLToPath(import.meta.url)){const mode=process.argv[2];if(process.argv.length===3&&['public','hidden'].includes(mode))process.stdout.write(appendDecodeFixture(mode==='hidden').content);else{console.error('usage: node scripts/fusion-base36-append.mjs public|hidden');process.exitCode=1;}}
