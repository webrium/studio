/**
 * Builds the step list of a project type: the core steps with the type's module steps
 * placed `after` / `before` an anchor (a core key, or a key of the same module).
 * Several steps at one anchor keep their registration order.
 */
export function assembleSteps(coreSteps, contributions) {
  const list = coreSteps.map((s) => ({ ...s }));
  const lastAfter = new Map(); // anchor key -> key of the step last inserted after it
  const lastBefore = new Map();

  const resolveAnchor = (anchor, module) => {
    for (const candidate of [anchor, `${module}.${anchor}`]) {
      if (list.some((s) => s.key === candidate)) return candidate;
    }
    throw new Error(`Module "${module}": the step anchor "${anchor}" does not exist.`);
  };

  for (const c of contributions) {
    if (list.some((s) => s.key === c.key)) throw new Error(`Module "${c.module}": the step key "${c.key}" is used twice.`);
    const step = { ...c.step, key: c.key, module: c.module };
    if (c.after) {
      const anchor = resolveAnchor(c.after, c.module);
      const at = list.findIndex((s) => s.key === (lastAfter.get(anchor) ?? anchor));
      list.splice(at + 1, 0, step);
      lastAfter.set(anchor, step.key);
    } else {
      const anchor = resolveAnchor(c.before, c.module);
      const at = list.findIndex((s) => s.key === anchor);
      const insertAt = lastBefore.has(anchor) ? list.findIndex((s) => s.key === lastBefore.get(anchor)) + 1 : at;
      list.splice(insertAt, 0, step);
      lastBefore.set(anchor, step.key);
    }
  }
  return list;
}
