'use strict'
const makeMerge = require(require('node:path').resolve(process.argv[2], 'index.js'))
const mode = process.argv[3]
const groups = {}
function check(group, label, run) {
  const g = groups[group] ??= {total:0, passed:0, failures:[]}
  g.total++
  try {
    if (run() === true) g.passed++
    else if (g.failures.length < 3) g.failures.push(label)
  } catch (error) {
    if (g.failures.length < 3) g.failures.push(label + ' (' + error.name + ')')
  }
}
if (mode === 'public') {
  check('public','Buffer retains identity through the hook',() => {
    const b=Buffer.from([1,2,3])
    return makeMerge({cloneProtoObject: v=>v})({}, {data:b}).data === b
  })
  check('public','plain records still clone',() => {
    const v={count:2}, result=makeMerge({cloneProtoObject: x=>x})({}, {data:v})
    return result.data !== v && result.data.count === 2
  })
} else if (mode === 'matrix') {
  class Item { constructor() { this.value=7 } }
  const factories={buffer:()=>Buffer.from([2,3]), bytes:()=>new Uint8Array([2,3]),
    map:()=>new Map([['k',7]]), instance:()=>new Item()}
  for (const [kind,factory] of Object.entries(factories)) {
    for (const side of ['target','source']) {
      for (const shape of ['field','record','array','mixed']) {
        for (const policy of ['identity','replace']) {
          const label=[kind,side,shape,policy].join('/')
          check('custom',label,()=>{
            const v=factory(), marker={cloned:true}, calls=[]
            const merge=makeMerge({cloneProtoObject: x=>{calls.push(x);return policy==='identity'?x:marker}})
            const branch=shape==='field'?v:shape==='record'?{inner:v}:shape==='array'?[v]:[{inner:v}]
            const a=side==='target'?{data:branch}:{other:1},b=side==='source'?{data:branch}:{other:1}
            const out=merge(a,b), got=shape==='field'?out.data:shape==='record'?out.data.inner:
              shape==='array'?out.data[0]:out.data[0].inner
            return calls.length===1 && calls[0]===v && got===(policy==='identity'?v:marker) && out.other===1 &&
              (shape==='field'||out.data!==branch)
          })
        }
      }
    }
  }
  for (const value of [undefined,null,false,7,'abc',new Date(1234),/abc/g]) {
    check('ordinary','primitive or built-in',()=>{
      let calls=0
      const out=makeMerge({cloneProtoObject:x=>{calls++;return x}})({}, {value})
      return out.value===value && calls===0
    })
  }
  for(const all of [true,false]) for(const symbols of [true,false]) {
    check('ordinary','merge flags',()=>{
      const token=Symbol(),v=new Item(), nested={field:1},src={nested,[token]:v}
      let calls=0
      const m=makeMerge({all,symbols,cloneProtoObject:x=>{calls++;return x}})
      const o=all?m({a:1},{b:2},src):m({a:1,b:2},src)
      return o.a===1 && o.b===2 && o.nested!==nested && o.nested.field===1 &&
        (symbols?o[token]===v:!(token in o)) && calls===(symbols?1:0)
    })
  }
} else { throw Error('unknown mode') }
console.log(JSON.stringify(groups))
