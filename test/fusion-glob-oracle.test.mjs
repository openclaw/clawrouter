import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import test from 'node:test';
import {broadCorpus,broadFixture,broadMetrics} from '../scripts/fusion-glob-oracle.mjs';
test('expanded corpus excludes ambiguous double stars and includes Unicode, separators and compositions',()=>{
 const c=broadCorpus();assert.equal(c.inputs.length,781);assert.equal(c.comparisons,c.patterns.length*c.inputs.length*2);assert.ok(c.comparisons>500000&&c.comparisons<=1000000);assert.equal(new Set(c.inputs).size,c.inputs.length);assert.ok(c.patterns.every(p=>!p.Pattern.includes('**')));
 assert.ok(c.patterns.some(p=>p.Pattern==='a?b'));assert.ok(c.patterns.some(p=>p.Pattern==='*{a,é}?'));assert.ok(c.inputs.includes('a😀b'));assert.ok(c.inputs.includes('a/b'));assert.ok(broadFixture(['original'],c).content.includes('oracle sanity'));
 const rows=[{variant:'original',patterns:c.patterns.length,inputs:c.inputs.length,comparisons:c.comparisons,expectedSha256:c.expectedSha256,actualSha256:c.expectedSha256,mismatches:0,compileErrors:0,preview:[]}];
 const receipt=()=>({valid:true,passed:true,events:rows.map(r=>({Action:'output',Output:'FUSION_GLOB_BROAD '+JSON.stringify(r)+'\n'}))});
 assert.equal(broadMetrics(receipt(),['original'],c)[0].passed,true);rows[0].compileErrors=1;assert.equal(broadMetrics(receipt(),['original'],c)[0].passed,false);rows[0].expectedSha256='0'.repeat(64);assert.throws(()=>broadMetrics(receipt(),['original'],c));
});

test('CLI emits the exact reproducible three-variant fixture',()=>{
 const output=execFileSync(process.execPath,['scripts/fusion-glob-oracle.mjs','original','cross','recovered'],{encoding:'utf8'});
 assert.equal(output,broadFixture(['original','cross','recovered']).content);
 assert.throws(()=>execFileSync(process.execPath,['scripts/fusion-glob-oracle.mjs','../unsafe'],{stdio:'pipe'}));
});
