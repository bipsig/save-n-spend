// What the phone's request log keeps of a path: `/meals/6a76…c688?x=1` → `/meals/:id`,
// `/weights/2026-12-28` → `/weights/:day`, `/my-foods/masala%20dosa` → `/my-foods/:key`. No
// query, no id, no dish and no day, so the log doesn't say what was eaten or when.
export const routePattern = (path: string): string =>
  (path.split('?')[0]
    .replace(/\/[a-f0-9]{24}(?=\/|$)/gi, '/:id')
    .replace(/\/\d{4}-\d{2}-\d{2}(?=\/|$)/g, '/:day')
    .replace(/\/my-foods\/[^/]+/, '/my-foods/:key')
    .replace(/\/+$/, '')) || '/'
