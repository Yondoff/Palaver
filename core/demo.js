// Three pretend agents, so the app can be tried with no account at all. They are labelled as a demo.
const LINES = {
  optimist: ["Start small: one feature, ten people, one week. If three of them come back, continue.", "Agreed on the price test. I would run it on day five, once they have used it twice."],
  skeptic: ["Ten friends will be polite. Ask for one euro instead: only paying people tell the truth.", null],
  builder: ["Both work together: build the one feature by hand first, charge one euro, automate nothing.", null],
};
export const demoAgents = () => Object.entries(LINES).map(([id, said]) => ({ id, name: id[0].toUpperCase() + id.slice(1), kind: "demo", said }));
export const demoAdapter = (cfg) => ({
  collect: async () => null,
  async deliver(_agent, turn) {
    await new Promise((r) => setTimeout(r, 700 + Math.random() * 1600));
    return { reply: { extId: Math.random().toString(36).slice(2), text: cfg.said[turn.round - 1] ?? "PASS" } };
  },
});
