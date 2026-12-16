import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex');
export const routingInstructions={
 structtag:'Add (*Tags).RenameKey(oldKey,newKey string) bool in tags.go. On success rename the single entry matching oldKey in place, preserving its pointer, value and order. Return false without mutation for a nil receiver, missing oldKey, multiple oldKey entries, or another entry already using newKey. Renaming a uniquely present key to itself returns true. A new key must be nonempty valid UTF-8 and contain no ASCII byte <=0x20, DEL, colon or double quote; other characters are permitted by the existing parser. Preserve Parse, Tags, String and Len behavior. Use only standard library; only tags.go is editable.',
 varint:'Add AppendUvarints(dst []byte, values ...uint64) ([]byte,error) in varint.go. Append canonical unsigned varint encodings of every value, supporting at most MaxValueUvarint63. Any value above that bound returns the exact ErrOverflow and dst unchanged; validate the entire batch before modifying any byte of the original destination backing array. Preserve the prefix. Reuse the backing array and perform zero heap allocations whenever all encoded values fit its remaining capacity. Grow correctly otherwise. An empty batch returns the original dst, preserving nil. Do not change existing APIs. Use only standard library; only varint.go is editable.',
 backoff:'Add ScaleInterval(base time.Duration,numerator,denominator uint64) (time.Duration,error) in exponential.go. Compute floor(base*numerator/denominator) exactly, with no floating point precision loss or intermediate-overflow rejection when the final result fits. Reject a negative base, a zero denominator, or a floored result above the maximum positive time.Duration; return zero and a nonnil error. Zero numerator and nonnegative zero base are valid when denominator is nonzero. Preserve every existing backoff API and behavior. Use only standard library; only exponential.go is editable.',
};
const cases={
 structtag:{public:[
 ['preserve',String.raw`t,_:=Parse("json:\"a,omitempty\" xml:\"b\"");a,b:=t.Tags()[0],t.Tags()[1];return t.RenameKey("json","yaml")&&t.Len()==2&&t.Tags()[0]==a&&t.Tags()[1]==b&&a.Value=="a,omitempty"&&t.String()=="yaml:\"a,omitempty\" xml:\"b\""`],
 ['atomic',String.raw`t,_:=Parse("a:\"1\" b:\"2\"");s:=t.String();return !t.RenameKey("a","b")&&!t.RenameKey("x","c")&&t.String()==s&&t.RenameKey("a","a")&&t.String()==s`],
 ['grammar',String.raw`for _,k:=range []string{"","a b","a:b","a\"b","a\x00b","a\x7fb",string([]byte{255})}{t,_:=Parse("a:\"v\"");if t.RenameKey("a",k)||t.String()!="a:\"v\""{return false}};return true`],
 ],hidden:[
 ['duplicate',String.raw`t,_:=Parse("a:\"1\" a:\"2\" b:\"3\"");s:=t.String();return !t.RenameKey("a","x")&&!t.RenameKey("a","a")&&t.String()==s`],
 ['nil_empty',String.raw`var t *Tags;if t.RenameKey("a","b"){return false};t,_=Parse("");return !t.RenameKey("a","b")&&t.Len()==0`],
 ['roundtrip',String.raw`for _,k:=range []string{"é","λ","field-name","x_y","a\\b","中"}{t,_:=Parse("a:\"line\\nquote\\\"\" b:\"keep\"");old:=t.Tags()[0];if !t.RenameKey("a",k)||t.Tags()[0]!=old{return false};r,e:=Parse(t.String());if e!=nil||r.Len()!=2||r.Tags()[0].Key!=k||r.Tags()[0].Value!=old.Value||r.Tags()[1].Key!="b"{return false}};return true`],
 ['sequence',String.raw`t,_:=Parse("a:\"one\" b:\"two\"");p:=t.Tags()[0];for _,k:=range []string{"c","d","e","a"}{old:=p.Key;if !t.RenameKey(old,k)||t.Tags()[0]!=p||p.Key!=k||p.Value!="one"{return false}};return t.String()=="a:\"one\" b:\"two\""`],
 ]},
 varint:{public:[
 ['batch',String.raw`got,e:=AppendUvarints([]byte{99},0,127,128,16384,MaxValueUvarint63);want:=[]byte{99};var b [10]byte;for _,v:=range []uint64{0,127,128,16384,MaxValueUvarint63}{n:=binary.PutUvarint(b[:],v);want=append(want,b[:n]...)};return e==nil&&bytes.Equal(got,want)`],
 ['atomic',String.raw`b:=bytes.Repeat([]byte{0xda},32);before:=append([]byte(nil),b...);got,e:=AppendUvarints(b[:2],1,128,MaxValueUvarint63+1);return e==ErrOverflow&&len(got)==2&&&got[0]==&b[0]&&bytes.Equal(b,before)`],
 ['allocation',String.raw`b:=make([]byte,2,64);return testing.AllocsPerRun(20,func(){var e error;fusionSink,e=AppendUvarints(b,1,128,16384,MaxValueUvarint63);if e!=nil{panic(e)}})==0&&&fusionSink[0]==&b[0]`],
 ],hidden:[
 ['oracle_grid',String.raw`for count:=1;count<=150;count++{values:=make([]uint64,count);want:=[]byte{1,2};var b [10]byte;for i:=range values{values[i]=(uint64(i+1)*6364136223846793005+uint64(count))&MaxValueUvarint63;n:=binary.PutUvarint(b[:],values[i]);want=append(want,b[:n]...)};got,e:=AppendUvarints([]byte{1,2},values...);if e!=nil||!bytes.Equal(got,want){return false}};return true`],
 ['capacities',String.raw`values:=[]uint64{0,128,MaxValueUvarint63};want:=[]byte{9};var temp [10]byte;for _,v:=range values{n:=binary.PutUvarint(temp[:],v);want=append(want,temp[:n]...)};for c:=1;c<=len(want)+2;c++{b:=make([]byte,1,c);b[0]=9;got,e:=AppendUvarints(b,values...);if e!=nil||!bytes.Equal(got,want)||(c>=len(want)&&&got[0]!=&b[0]){return false}};return true`],
 ['empty',String.raw`got,e:=AppendUvarints(nil);if e!=nil||got!=nil{return false};b:=[]byte{4,5};got,e=AppendUvarints(b);return e==nil&&len(got)==2&&&got[0]==&b[0]`],
 ['overflow_positions',String.raw`for i:=0;i<3;i++{v:=[]uint64{1,128,77};v[i]=^uint64(0);b:=bytes.Repeat([]byte{0xee},64);got,e:=AppendUvarints(b[:3],v...);if e!=ErrOverflow||len(got)!=3||&got[0]!=&b[0]||!bytes.Equal(b,bytes.Repeat([]byte{0xee},64)){return false}};return true`],
 ]},
 backoff:{public:[
 ['floor',String.raw`for _,x:=range []struct{b time.Duration;n,d uint64;w time.Duration}{{5,3,2,7},{1,1,2,0},{0,99,2,0},{100,0,3,0},{time.Duration(1<<63-1),1,1,time.Duration(1<<63-1)}}{got,e:=ScaleInterval(x.b,x.n,x.d);if e!=nil||got!=x.w{return false}};return true`],
 ['intermediate',String.raw`got,e:=ScaleInterval(time.Duration(1<<63-1),^uint64(0),^uint64(0));return e==nil&&got==time.Duration(1<<63-1)`],
 ['errors',String.raw`for _,x:=range []struct{b time.Duration;n,d uint64}{{-1,0,1},{1,1,0},{time.Duration(1<<63-1),2,1}}{got,e:=ScaleInterval(x.b,x.n,x.d);if e==nil||got!=0{return false}};return true`],
 ],hidden:[
 ['oracle_grid',String.raw`for _,b:=range []time.Duration{0,1,999,9007199254740993,time.Duration(1<<63-1)}{for _,n:=range []uint64{0,1,3,1<<32+1,^uint64(0)}{for _,d:=range []uint64{1,2,7,1<<32-1,^uint64(0)}{w:=new(big.Int).Mul(big.NewInt(int64(b)),new(big.Int).SetUint64(n));w.Quo(w,new(big.Int).SetUint64(d));got,e:=ScaleInterval(b,n,d);if w.IsInt64(){if e!=nil||int64(got)!=w.Int64(){return false}}else if e==nil||got!=0{return false}}}};return true`],
 ['fraction_boundary',String.raw`got,e:=ScaleInterval(time.Duration(1<<63-1),2,2);if e!=nil||got!=time.Duration(1<<63-1){return false};got,e=ScaleInterval(time.Duration(1<<63-1),3,2);return e!=nil&&got==0`],
 ['negative_grid',String.raw`for _,b:=range []time.Duration{-1,-10,time.Duration(-1<<63)}{for _,n:=range []uint64{0,1,^uint64(0)}{v,e:=ScaleInterval(b,n,1);if e==nil||v!=0{return false}}};return true`],
 ['tiny_quotients',String.raw`for n:=uint64(0);n<100;n++{v,e:=ScaleInterval(1,n,^uint64(0));if e!=nil||v!=0{return false}};return true`],
 ]},
};
export function routingFixture(label,hidden=false){
 assert.ok(Object.hasOwn(cases,label));const split=hidden?'hidden':'public',rows=cases[label][split],name='TestFusionRouting'+(hidden?'Hidden':'Public');
 const imports=['crypto/sha256','encoding/hex','encoding/json','testing',...(label==='varint'?['bytes','encoding/binary']:label==='backoff'?['time',...(hidden?['math/big']:[])]:[])];
 const sink=label==='varint'?`var fusionSink${split} []byte`:'';
 let content=`package ${label}\nimport(${imports.map(s=>JSON.stringify(s)).join(';')})\n${sink}\nfunc ${name}(t *testing.T){cases:=[]struct{name string;run func()bool}{\n${rows.map(([n,c])=>'{'+JSON.stringify(n)+',func()bool{'+c+'}},').join('\n')}\n};values:=[]bool{};failures:=[]string{};for _,c:=range cases{ok:=func()(ok bool){defer func(){if recover()!=nil{ok=false}}();return c.run()}();values=append(values,ok);if !ok{failures=append(failures,c.name)}};a,_:=json.Marshal(values);h:=sha256.Sum256(a);raw,_:=json.Marshal(map[string]interface{}{"split":"${split}","cases":len(values),"failures":failures,"mismatches":len(failures),"actualSha256":hex.EncodeToString(h[:])});t.Logf("FUSION_ROUTING %s",raw);if len(failures)>0{t.Errorf("%d groups failed",len(failures))}}\n`;
 if(label==='varint')content=content.replaceAll(/fusionSink(?!public|hidden)/g,'fusionSink'+split);
 return{path:'fusion_routing_'+split+'_test.go',name,content,count:rows.length,caseNames:rows.map(r=>r[0]),expectedSha256:hash(JSON.stringify(rows.map(()=>true)))};
}

const exampleTransport={"path": "fusion_example_transport_test.go", "content": "package backoff_test\nimport(\"fmt\";\"io\";\"net/http\";\"os\";\"strings\";\"sync/atomic\";\"testing\")\nvar fusionExampleRequests atomic.Int64\ntype fusionExampleTransport struct{}\nfunc(fusionExampleTransport)RoundTrip(r *http.Request)(*http.Response,error){if r.Method!=\"GET\"||r.URL.String()!=\"http://httpbin.org/get\"{return nil,fmt.Errorf(\"unexpected example request\")};fusionExampleRequests.Add(1);return &http.Response{StatusCode:200,Header:make(http.Header),Body:io.NopCloser(strings.NewReader(\"\")),Request:r},nil}\nfunc TestMain(m *testing.M){http.DefaultClient.Transport=fusionExampleTransport{};code:=m.Run();if fusionExampleRequests.Load()!=1{fmt.Fprintln(os.Stderr,\"expected exactly one example request\");code=1};os.Exit(code)}\n"};
export function routingSupportFixtures(label){assert.ok(Object.hasOwn(routingInstructions,label));return label==='backoff'?[{...exampleTransport}]:[];}
