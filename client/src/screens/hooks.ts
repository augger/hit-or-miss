/**
 * Late-bound navigation hooks. Screens import each other in a circle
 * (home → solo → final → home), so cross-links go through here and are
 * filled in by main.ts at startup.
 */

export const hooks = {
  home: () => {},
  host: () => {},
  join: (_code?: string) => {},
};
