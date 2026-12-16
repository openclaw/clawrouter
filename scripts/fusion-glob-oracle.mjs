import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const tokens=[['a','a','a'],['b','b','b'],['é','é','é'],['/','/','/'],['?','.','[^/]'],['*','.*','[^/]*'],['[ab]','[ab]','[ab]'],['{a,é}','(a|é)','(a|é)']];
export function broadCorpus(){
 const patterns=[];
 const visit=(parts,left)=>{if(parts.length){const pattern=parts.map(p=>p[0]).join('');if(!pattern.includes('**'))patterns.push({Pattern:pattern,Unrestricted:'(?s)^'+parts.map(p=>p[1]).join('')+'$',Separated:'(?s)^'+parts.map(p=>p[2]).join('')+'$'});}if(left)for(const t of tokens)visit([...parts,t],left-1);};visit([],3);patterns.sort((a,b)=>a.Pattern<b.Pattern?-1:a.Pattern>b.Pattern?1:0);
 assert.equal(new Set(patterns.map(p=>p.Pattern)).size,patterns.length);
 const inputs=[''];let layer=[''];for(let n=1;n<=4;n++){layer=layer.flatMap(s=>['a','b','é','😀','/'].map(c=>s+c));inputs.push(...layer);}
 const expected=[];for(const separated of [false,true])for(const pattern of patterns){const regex=new RegExp((separated?pattern.Separated:pattern.Unrestricted).slice(4),'su');for(const input of inputs)expected.push(regex.test(input)?1:0);}
 return{patterns,inputs,comparisons:expected.length,expectedSha256:createHash('sha256').update(Buffer.from(expected)).digest('hex')};
}
export function broadFixture(names,corpus=broadCorpus()){
 assert.ok(names.length>=1&&names.length<=4&&new Set(names).size===names.length&&names.every(n=>/^[a-z]+$/.test(n)));
 return{path:'broad_oracle_test.go',content:`package globtest
import("crypto/sha256";"encoding/hex";"encoding/json";"regexp";"testing";${names.map(n=>`${n} "fusioncompare/${n}"`).join(';')})
type broadMatcher interface{Match(string)bool}
type broadPattern struct{Pattern,Unrestricted,Separated string}
func TestFusionGlobBroadOracle(t *testing.T){
 var patterns []broadPattern;var inputs []string
 if err:=json.Unmarshal([]byte(\`${JSON.stringify(corpus.patterns)}\`),&patterns);err!=nil{t.Fatal(err)}
 if err:=json.Unmarshal([]byte(\`${JSON.stringify(corpus.inputs)}\`),&inputs);err!=nil{t.Fatal(err)}
 for _,c:=range []struct{expression,input string;want bool}{{"(?s)^a.b$","aéb",true},{"(?s)^a.b$","a😀b",true},{"(?s)^a[^/]b$","a/b",false},{"(?s)^a.*b$","a/b",true}}{if regexp.MustCompile(c.expression).MatchString(c.input)!=c.want{t.Fatal("oracle sanity")}}
 names:=[]string{${names.map(JSON.stringify).join(',')}}
 compilers:=[]func(string,bool)(broadMatcher,error){${names.map(n=>`func(p string,separated bool)(broadMatcher,error){if separated{return ${n}.Compile(p,'/')};return ${n}.Compile(p)}`).join(',')}}
 for index,compile:=range compilers{t.Run(names[index],func(t *testing.T){actual,expected:=make([]byte,0,${corpus.comparisons}),make([]byte,0,${corpus.comparisons});mismatches,compileErrors:=0,0;preview:=[]map[string]interface{}{}
 for _,separated:=range []bool{false,true}{for _,p:=range patterns{expression:=p.Unrestricted;if separated{expression=p.Separated};oracle,err:=regexp.Compile(expression);if err!=nil{t.Fatal(err)};matcher,compileErr:=compile(p.Pattern,separated);if compileErr!=nil{compileErrors++}
 for _,input:=range inputs{want:=oracle.MatchString(input);got:=false;if compileErr==nil{got=matcher.Match(input)};var w,g byte;if want{w=1};if got{g=1};expected=append(expected,w);actual=append(actual,g);if want!=got{mismatches++;if len(preview)<8{preview=append(preview,map[string]interface{}{"pattern":p.Pattern,"input":input,"separated":separated,"want":want,"got":got})}}}
 }};ah,eh:=sha256.Sum256(actual),sha256.Sum256(expected);row:=map[string]interface{}{"variant":names[index],"patterns":len(patterns),"inputs":len(inputs),"comparisons":len(actual),"compileErrors":compileErrors,"mismatches":mismatches,"actualSha256":hex.EncodeToString(ah[:]),"expectedSha256":hex.EncodeToString(eh[:]),"preview":preview};raw,err:=json.Marshal(row);if err!=nil{t.Fatal(err)};t.Logf("FUSION_GLOB_BROAD %s",raw)
 })}
}
`};
}
export function broadMetrics(receipt,names,corpus){
 assert.equal(receipt.valid,true);assert.equal(receipt.passed,true);const text=receipt.events.filter(e=>e.Action==='output').map(e=>e.Output??'').join('');
 const rows=[...text.matchAll(/FUSION_GLOB_BROAD (\{[^\n]+\})/g)].map(m=>JSON.parse(m[1]));assert.deepEqual(rows.map(r=>r.variant),names);
 return rows.map(row=>{assert.equal(row.patterns,corpus.patterns.length);assert.equal(row.inputs,corpus.inputs.length);assert.equal(row.comparisons,corpus.comparisons);assert.equal(row.expectedSha256,corpus.expectedSha256);assert.match(row.actualSha256,/^[a-f0-9]{64}$/);assert.ok(Number.isSafeInteger(row.mismatches)&&row.mismatches>=0&&row.mismatches<=row.comparisons);assert.ok(Number.isSafeInteger(row.compileErrors)&&row.compileErrors>=0&&row.compileErrors<=2*row.patterns);assert.ok(Array.isArray(row.preview)&&row.preview.length===Math.min(8,row.mismatches));assert.equal(row.actualSha256===row.expectedSha256,row.mismatches===0);return{...row,passed:row.mismatches===0&&row.compileErrors===0};});
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 const names=process.argv.slice(2);process.stdout.write(broadFixture(names.length?names:['original']).content);
}
