// core/source.js: the launch policy — which agent the review binds, and
// which source a copy opens against. Pure: the adapter supplies the facts
// (agents, spaces, the remembered tab) and the liveness check.

// One candidate is unambiguous; several prefer the tab this review last
// bound; otherwise leave it to the picker rather than guess.
export function pickAgent(candidates, rememberedTab) {
  if (candidates.length === 1) return candidates[0];
  return candidates.find((a) => a.tab === rememberedTab) ?? null;
}

// The source a copy opens against: the resolved one, else the draft's when
// its agent is alive, else the last bound source when alive, else nothing
// (the View offers the picker). The draft and the remembered source are kept
// apart so closing a pass never forgets the tab.
export function chooseSource({ resolved, draft, remembered }, alive) {
  if (resolved) return resolved;
  if (draft?.source && alive(draft.source)) return draft.source;
  if (remembered && alive(remembered)) return remembered;
  return null;
}
