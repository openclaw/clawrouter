export function* partnerDraws(models, anchor, partner, anchorIndex) {
  for (const [index, draw] of models[partner].entries()) {
    if (anchor !== partner || index !== anchorIndex) yield draw;
  }
}
