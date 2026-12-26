export class IncompleteGatewayVerificationError extends Error {
  constructor() { super('gateway_verification_incomplete'); }
}

export function verificationOutcome(value, expectedTests, { requireCompilerVerification = false } = {}) {
  const compilerPassed = value?.compilerPassed;
  if (typeof requireCompilerVerification !== 'boolean'
    || compilerPassed !== undefined && typeof compilerPassed !== 'boolean') {
    throw new IncompleteGatewayVerificationError();
  }
  if (value?.valid !== true || typeof value.passed !== 'boolean'
    || ['skipped', 'cancelled', 'todo'].some(key => value[key] !== undefined && value[key] !== 0)) {
    throw new IncompleteGatewayVerificationError();
  }
  if (value.kind === 'compile-failed') {
    if (value.passed !== false || value.assertions !== 0 || compilerPassed === true) throw new IncompleteGatewayVerificationError();
    return { kind: 'compile-failed', valid: true, assertions: 0, passed: false,
      ...(requireCompilerVerification || compilerPassed !== undefined ? { compilerPassed: false } : {}) };
  }
  if (value.kind === 'runtime-failed') {
    if (value.passed !== false || value.assertions !== 0 || compilerPassed !== true) throw new IncompleteGatewayVerificationError();
    return { kind: 'runtime-failed', valid: true, assertions: 0, passed: false, compilerPassed: true };
  }
  if (value.assertions !== expectedTests) {
    throw new IncompleteGatewayVerificationError();
  }
  if (requireCompilerVerification && compilerPassed === undefined || value.passed && compilerPassed === false) {
    throw new IncompleteGatewayVerificationError();
  }
  return { valid: true, assertions: expectedTests, passed: value.passed,
    ...(compilerPassed !== undefined ? { compilerPassed } : {}) };
}
