import { readFile } from 'node:fs/promises';
import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';

const label = value => typeof value === 'string' && value.trim() === value && value.length > 0;

export function fitDomainPolicy({ models, cases, maxSuccessRateDrop }) {
  const useCosts = maxSuccessRateDrop !== undefined;
  if (!Array.isArray(models) || !models.length || !Array.from(models).every(label) || new Set(models).size !== models.length
      || !Array.isArray(cases) || !cases.length
      || useCosts && !(Number.isFinite(maxSuccessRateDrop) && maxSuccessRateDrop >= 0 && maxSuccessRateDrop <= 1)) {
    throw new Error('invalid_domain_calibration');
  }
  const stats = () => ({ cases: 0, scores: models.map(() => 0), meanCosts: useCosts ? models.map(() => 0) : null });
  const totals = stats();
  const domains = new Map();
  const seen = new Set();
  for (const entry of cases) {
    if (!entry || !label(entry.id) || !label(entry.domain) || seen.has(entry.id)
        || !Array.isArray(entry.successes) || entry.successes.length !== models.length
        || !Number.isSafeInteger(entry.attempts) || entry.attempts < 1
        || !Array.from(entry.successes).every(n => Number.isSafeInteger(n) && n >= 0 && n <= entry.attempts)
        || useCosts && (!Array.isArray(entry.meanCosts) || entry.meanCosts.length !== models.length
          || !Array.from(entry.meanCosts).every(n => Number.isFinite(n) && n >= 0))) {
      throw new Error('invalid_domain_case');
    }
    seen.add(entry.id);
    if (!domains.has(entry.domain)) domains.set(entry.domain, stats());
    for (const group of [domains.get(entry.domain), totals]) {
      group.cases++;
      for (const [i, count] of entry.successes.entries()) {
        group.scores[i] += count / entry.attempts;
        if (useCosts) group.meanCosts[i] += (entry.meanCosts[i] - group.meanCosts[i]) / group.cases;
      }
    }
  }
  function winner({ scores, meanCosts, cases: caseCount }) {
    const maximum = scores.reduce((largest, score) => Math.max(largest, score), 0);
    const tolerance = 1e-12 * Math.max(1, maximum);
    if (!useCosts) return models[scores.findIndex(score => maximum - score <= tolerance)];
    const gap = maxSuccessRateDrop * caseCount + tolerance;
    const eligible = scores.map((score, i) => i).filter(i => maximum - scores[i] <= gap);
    const minimumCost = eligible.reduce((lowest, i) => Math.min(lowest, meanCosts[i]), Infinity);
    const costTolerance = 1e-12 * minimumCost;
    const cheapest = eligible.filter(i => meanCosts[i] - minimumCost <= costTolerance);
    const bestScore = cheapest.reduce((highest, i) => Math.max(highest, scores[i]), 0);
    return models[cheapest.find(i => bestScore - scores[i] <= tolerance)];
  }
  return { defaultModel: winner(totals), domains: Object.fromEntries(
    Array.from(domains, ([domain, group]) => [domain, winner(group)])) };
}

export function modelForDomain(policy, domain) {
  if (!policy || !label(policy.defaultModel) || !policy.domains || typeof policy.domains !== 'object'
      || Array.isArray(policy.domains) || !label(domain)) throw new Error('invalid_domain_policy');
  if (!Object.hasOwn(policy.domains, domain)) return policy.defaultModel;
  const model = policy.domains[domain];
  if (!label(model)) throw new Error('invalid_domain_model');
  return model;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [action, file, domain, ...extra] = process.argv.slice(2);
    if (!file || extra.length || !(action === 'fit' && domain === undefined || action === 'route' && label(domain))) {
      throw new Error('usage: fusion-domain-router.mjs fit <calibration.json> | route <policy.json> <domain>');
    }
    const input = JSON.parse(file === '-' ? await text(process.stdin) : await readFile(file, 'utf8'));
    const result = action === 'fit' ? fitDomainPolicy(input) : modelForDomain(input, domain);
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
