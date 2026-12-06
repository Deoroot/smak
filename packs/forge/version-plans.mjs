// The forge: the plan.json of a place with versions and how to get from it the plan of a version and visit
// (the game's Babylon test page; the tests). No dependencies: it is bundled with the prototype.
//   plan.json = what is the same in all versions (rooms, surroundings, pieces...)
//             + versions: { id: { seed, retry, checks, what changes (doors, props, lights...),
//                                  visits: [{ seed, enemies, loot, figures }] } }
// The visit is one of the baked entry seeds (versions.mjs, VISITS); the server picks version and visit and
// all the players of the game load the same.

/** What is of each visit (the rest of the version is the same in all its visits: versions.mjs). */
export const PER_VISIT = ["enemies", "loot", "figures"];
/** What the plan carries apart, not as place data. */
const APART = ["version", "visit", "seed", "retry"];

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The plan.json of forgeVersions(...) (versions.mjs): common + versions with their visits. */
export function versionsPlan(rv) {
  const bases = rv.versions.map((v) => v.plan);
  const keys = [...new Set(bases.flatMap((p) => Object.keys(p)))].filter((k) => !PER_VISIT.includes(k) && !APART.includes(k));
  const common = keys.filter((k) => bases.every((p) => same(p[k], bases[0][k])));
  const own = keys.filter((k) => !common.includes(k));
  const plan = Object.fromEntries(common.map((k) => [k, bases[0][k]]));
  plan.versions = Object.fromEntries(rv.versions.map((v) => [v.id, {
    seed: v.plan.seed,
    retry: { requested: v.retry.requested, used: v.retry.used, discarded: v.retry.discarded },
    checks: v.results.map(({ id, ok }) => ({ id, ok })),
    ...Object.fromEntries(own.filter((k) => k in v.plan).map((k) => [k, v.plan[k]])),
    visits: v.visits.map((x) => ({ seed: x.plan.visit, ...Object.fromEntries(PER_VISIT.map((k) => [k, x.plan[k]])) })),
  }]));
  return plan;
}

/** The versions of a plan.json (empty if it is of a place without versions). */
export const versionsOf = (plan) => Object.keys(plan.versions ?? {});

/**
 * The plan of a version and visit, as Node forges it (forgeVersion(...).visits[visit].plan, plus "exported").
 * version null: the first. A plan without versions is returned as it is.
 */
export function visitPlan(plan, version = null, visit = 0) {
  if (!plan.versions) return plan;
  const id = version ?? versionsOf(plan)[0], v = plan.versions[id];
  if (!v) throw new Error(`the plan has no version "${id}" (it has ${versionsOf(plan).join(", ")})`);
  const x = v.visits[visit];
  if (!x) throw new Error(`version "${id}" has no visit ${visit} (it has ${v.visits.length})`);
  const { versions: _, ...common } = plan;
  const { visits: __, retry: ___, checks: ____, seed, ...own } = v;
  const { seed: sv, ...ofVisit } = x;
  return { ...common, ...own, ...ofVisit, version: id, visit: sv, seed };
}
