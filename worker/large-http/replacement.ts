// Persistent logical slot -> exceptional native identity. A second exceptional
// replacement is deliberately unsupported: retain custody instead of leaking
// an unbounded number of uncertain native operations/identities.
export interface Replacement {schema:1;slot:number;after:number}
export function validateReplacement(r:Replacement):void {
 if(r?.schema!==1||!Number.isSafeInteger(r.slot)||r.slot<0||r.slot>=8||!Number.isSafeInteger(r.after)||r.after<1||r.after>=Number.MAX_SAFE_INTEGER||Object.keys(r).sort().join()!=='after,schema,slot')throw Error('slot_replacement_invalid');
}
export function replacementName(r:Replacement):string {
 validateReplacement(r);return 'large-http-slot-'+r.slot+'-replacement-'+r.after;
}
