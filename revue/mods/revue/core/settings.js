// core/settings.js: the settings contract — defaults, enums and the merge.
// Pure: reading the installed mod.json is the adapter's job.

export const DEFAULT_SETTINGS = {
  filter: "unstaged",
};

export const ENUMS = {
  filter: ["unstaged", "staged", "all"],
};

// Merge `given` over `defaults`; defaults define the keys and their enums.
export function mergeSettings(defaults, given, problems = []) {
  const result = { ...defaults };
  if (given === null || typeof given !== "object" || Array.isArray(given)) {
    if (given !== undefined) problems.push("settings must be an object");
    return result;
  }
  for (const [key, value] of Object.entries(given)) {
    if (!(key in defaults)) {
      problems.push(`${key} is not a setting`);
      continue;
    }
    const allowed = ENUMS[key];
    if (allowed && !allowed.includes(value)) {
      problems.push(`${key} must be one of ${allowed.join(", ")}`);
      continue;
    }
    result[key] = value;
  }
  return result;
}
