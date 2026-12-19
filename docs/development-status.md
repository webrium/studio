# Development status and hand-over

Read this first when resuming work (then `README.md`, `modules/nitrocode/docs/nitro-design.md`, `modules/nitrocode/docs/templates.md`). Last updated 2026-12-19.

## 1. Goal

**WebriumStudio** is a local Node/Vue tool that automates creating **NitroCode sites** (Webrium PHP framework + the `cms` plugin). It creates the
project, installs plugins, applies brand colours, lets the user design pages, and exports a zip. The user is the product owner and reviews each step.

**Nitro Design** (phase 7, the current work) is the page builder inside Studio. The target experience, as the user described it:

1. A **list of the pages** already created, with a **Create page** button.
2. Create page opens a **gallery of ready-made page templates** (with a visual preview) or "custom page" = an empty page.
3. Either way the user lands in a **design canvas** (like the `pagebuilder2` editor): a live preview, the section outline, a library of sections to add,
   and the content of the selected section to edit.
4. Many variants of everything: several heroes, many sections, many complete page templates (home, about, contact, ...). Choosing a section injects its
   **real code** (PHP view + free Tailwind classes) into the site; `npm run build` generates the classes.
5. Content stays editable from the Cms admin panel and the NitroApi, because pages are Cms **dynamic data-builder pages**.

Why not `pagebuilder2`: it has a closed set of item types and Tailwind classes (made for admins on a live site without a build). Studio only runs

**Where we are now (the work stream): ready-made templates.** The infrastructure is done; the user is building a **library of designed, ready-made site
templates** (sections, page templates, header/footer, motion, forms, theme views). The first accepted one is **`angle`** (business/startup, English by
default, RTL-ready; see item 0 in section 5). The next designs wait for the user's references (screenshots, links): follow section 5a when they arrive.
Around this work we also extended the neighbours: the `webrium/console` framework package (plugin npm dependencies, released as 2.4.0), the shared
`org-plugins` repository (the `insight` plugin 1.2.5 declares its npm packages) and Studio's plugin job (new `npm_deps` step).

**Repositories (details in README):** the core `studio` repo (this one) and the module repo `modules/nitrocode/` (`studio-modules-nitrocode`, gitignored in the
core; commit inside it separately). Library files, the Nitro Design code and `templates.md` live in the module repo.
development sites, so a build costs nothing and the design may use anything.

## 2. Standing rules from the user (keep following them)

- No built-in AI; Claude Code works from outside. **Never change `cms`, site core code or other plugins**; `pagebuilder2` only with the user's explicit OK.
- Export zip includes `vendor/`. Sites are single-language, `fa` unless the site declares otherwise: a site template lists its `locales`, the apply dialog picks the sample-content language and can set `LOCALE` in `.env` (see `templates.md`, "Languages of a site template"). Studio runs sites in dev mode only.
- Studio UI: fully English, LTR, dark console look. **Never native `alert/confirm/prompt`**: use `web/src/dialogs.js` (SweetAlert2). Prefer established
  libraries (installed with npm) over hand-written widgets (SortableJS is used for drag and drop).
- The local DB password (see Settings) and NitroApi tokens are secrets: only in Studio's SQLite (`project_secrets`), never printed, logged, committed, exported.
- Never drop a database or delete a folder unless asked. Do not commit or push unless asked. Stop only processes you started.
- **Every complete site template must bring its blog views** (list and post theme views, `views` key, latest-posts home section, footer `Blog` link): see `templates.md`, "Adding to the library".
- The user wants short replies in Persian (max two short paragraphs); docs and code are English.
- The user judges **workflow and UI first**: the library is deliberately trivial for now. The first UI (one "Site design" page with forms) was rejected as
  "a joke"; the page list / gallery / canvas structure below is what they asked for. Expect more UI feedback.

## 3. What exists

Phases 0-4 and the export are done (see README). Phase 5-6 (a workshop on `pagebuilder2`, a Studio section library) were **removed**. Phase 7 is in place:

| Area | State |
| --- | --- |
| Pages list | cards with a schematic of the sections, address, home/published/hidden; "deleted on the site" detection with "Remove from list" |
| Create page | gallery of templates drawn as stacks of schematics + Blank page; title, address, "use as home page"; job with progress overlay |
| Editor | outline (drag and drop, remove), "+ Add" library grouped by kind, live iframe preview (desktop/tablet/phone, scrolls to the selected section), field editor with autosave, Publish/Hide, Delete |
| Library | **50 sections** (10 plain incl. 3 heroes, **15 `angle-*`**, **12 `solid-*`**, **13 `ocean-*`**); **25 page templates** (composed: starter, business, landing, about, services, contact, the `angle-*` pages business/about/services/pricing/contact, the `solid-*` pages and the four `ocean-*` pages; locked: `launch` and the four `atelier-*`); **6 site templates** (`business`, `launch` = plain trial; `atelier` = test, rejected as a design; **`angle` = the accepted designed site**, 5 pages + blog views + contact form + motion; **`solid` = the third, dark product site with slanted bands, in review**; **`ocean` = the fourth, a light expert-profile site (doctor, therapist, author, teacher), in review**); 6 headers and 6 footers (classic, centered, studio, angle, solid, ocean); 1 form (`contact`, FormBuilder). `npm run check:library` validates it (last: valid, 94 items) |
| Templates and sites | page templates are *composed* or *locked* (fixed design, content only); a site template creates all pages + header + footer in one job; `modules/nitrocode/docs/templates.md` |
| Site extras | site template keys beyond pages/chrome: `motion` (CSS + small script installed once), `forms` (FormBuilder forms made through its NitroApi), `views` (theme view overrides, e.g. Angle blog list and post), `locales` (languages with complete sample content; checked by `check:library`), `chrome.links` (extra footer/header links such as "Blog"), `brand` (suggested theme) |
| Header and footer | design = theme component copied once (`Components/Chrome/`, `.env` `COMPONENT_HEADER/FOOTER`), data = Cms header/footer settings written by `php/chrome-settings.php`; UI "Header & footer" |
| Backend | jobs `nitro-design-apply` (one page), `nitro-site-apply` (whole site), `nitro-chrome-apply`; core in `server/nitro/apply.js`; routes under `/api/modules/nitrocode/projects/:id/design`; side scripts `issue-api-key.php`, `set-home-page.php`, `delete-page.php`, `chrome-settings.php` |
| Plugins job | `plugins-change` has a step `npm_deps` (between `migrate` and `build`): a plugin definition may declare `"npm": {"pkg": "range"}`; the Console (>= 2.4.0) adds them to the project `package.json`, Studio runs `npm install` when they are missing from `node_modules` (`server/projects/plugin-npm.js`; details in `docs/plugins.md`) |
| Verified | create from template / blank, switch template, add / remove / reorder sections (also by mouse drag), autosave, hide/publish, delete (also pages deleted in the admin), home page promotion; every class of the section code present in the built CSS. Templates and sites (2026-12-16, on test1, then cleaned up): `business` site (4 pages, one build, menu, CTA, footer, 107 of 107 classes), locked page (content edited, layout change refused with 409, project-edited view kept on re-apply), `launch` site (locked home, centered header, simple footer), locked to composed and back on the same page, `nitro-chrome-apply` (design switch + data); `atelier` site on the scratch project `atelierlab` (4 locked pages, `studio` header and footer, suggested theme applied from the UI route, 192 of 192 classes, RTL, LTR and phone width looked at) |

Code map: `modules/nitrocode/server/nitro/` (library loader and composer, files, job, routes, NitroApi `dynamic-pages` client), `modules/nitrocode/design/`
(the library), `modules/nitrocode/web/Design{Page,New,Editor}.vue` + `SectionWire.vue`, `SectionFields.vue`, `DesignLeaf.vue`, `JobOverlay.vue`.
The section contract, file layout, job steps and HTTP API are in `modules/nitrocode/docs/nitro-design.md`; page templates (composed and locked), site templates and the header and footer in `modules/nitrocode/docs/templates.md`.

## 4. Things learned the hard way

- **Dev API restarts**: `npm run dev` now watches `server/` and `modules/` (it used to watch only `server/`, so module changes needed a manual restart).
  The built UI (`npm run build`) is served statically by the API server: restart it after a build when testing without Vite.
- **View engine and OPcache compare file times in whole seconds**: a page view rewritten within the second of its last compile keeps serving the old one.
  `installFiles` dates the page view 3 s ahead and the job's verify step looks again before failing.
- NitroApi: rate limit 120 requests a minute per key (error `rate_limited`); `create` refuses slug `/` (the home step promotes the page with a side script);
  `update-structure` replies `{changes: {kept, added, reset, removed}}`; `list` replies `{data: [...]}`; a dynamic page needs at least one field (an empty
  page carries the placeholder `nitro_empty`); no delete action (hence `delete-page.php`, which repeats the admin's "remove page"); `upload-image` exists
  but is not used yet.
- The client theme must be active ("Brand & theme" applied) before Nitro Design works: only then the theme `site.css` scans the Nitro partials for classes.
- Section partials in `Components/Nitro/` are copied **once** and then belong to the project; the generated page view is rewritten on every apply.
- Webrium view syntax: `@{{ }}` escapes; `w-if`, `w-for` are attributes; no directive or `*/` inside view comments.
- **The view engine rewrites a `<?= ?>` placed between attributes** (treats it as a dynamic attribute and quotes it: "Closure could not be converted to string", "Unmatched ')'"). Put the expression inside a quoted value. `markupProblems` rejects it.
- Chrome settings side script must load `app/Config/Config.php` (`svg_icon_exists` and other helpers live there), and its helper names must not clash with framework helpers (`text()` does).
- Headless screenshots: `loading="lazy"` images stay blank unless the viewport is tall (use DevTools `Emulation.setDeviceMetricsOverride`).

## 5. What is needed next

Infrastructure for templates, sites and chrome is done (`modules/nitrocode/docs/templates.md`); what is left is mostly **content and quality**. Order proposed to the user; ask before each step.

0. **`angle` (done and approved, 2026-12-19)**: business/startup site rebuilt from the user's reference (HTML5 UP "Directive"; Tailwind + theme tokens, no code or assets copied). English by default, RTL-ready. It consists of: 15 `angle-*` sections, 5 composed pages (home `angle-business`, About at `/about-us` because the Cms seeds `/about`, Services, Pricing, Contact), header and footer `angle`, motion (`design/motion/angle/`), a FormBuilder contact form made by the site job through its NitroApi, theme views for the blog list and post (`design/theme-views/angle/`), a "latest posts" home section (`angle-posts`) with a footer "Blog" link (`chrome.links`), the `edge: angled|flat` option on stats/features/testimonials, a hero and tiles background photo, and `locales: [en, fa]`. How each piece works, its gotchas and checks: `modules/nitrocode/docs/templates.md`, section "`angle`". Still open (only if the user wants): hover tilt on cards, layered backgrounds for process/pricing/FAQ, Angle designs for tag archive, search and login pages (they use the Cms defaults), "Blog" in the header menu (`chrome.links` with `header: true`).
0b. **`solid` (built 2026-12-19, awaiting the user's review)**: from the HTML5 UP "Solid State" zip (`~/Downloads`). 12 `solid-*` sections, 5 composed pages, blog views and latest-posts section, header/footer `solid`, motion reused from `angle`, brand in the site template; details in `modules/nitrocode/docs/templates.md`, section "`solid`". Along the way: the site job now **installs the template's own `brand` theme when the project has none** (step `theme`; the apply button no longer waits for a theme), and `installFiles` copies sample images used only by a template's value overrides. Scratch projects: 8 `themelab` (angle on a fresh project) and 9 `solidlab` (solid, port 8105, `LOCALE=en`); remove from Studio when no longer useful.
0c. **`ocean` (built 2026-12-19, awaiting the user's review)**: modelled on a company client site (an expert's profile site; the user said it may be used and that its code is in `PHP/org-nitrosites/org-komarati`), but **composed, not locked**, and with no client content copied. 13 `ocean-*` sections (several new layouts: waterline hero, fading-picture showcase, panorama with an elliptical edge, tabs, milestones on a line, lettered notebook), 4 composed pages, blog views, latest-posts section, header/footer `ocean`, and a new motion set `design/motion/ocean/` (angle + **tabs**). Details and gotchas in `modules/nitrocode/docs/templates.md`, section "`ocean`". Scratch project 10 `oceanlab` (port 8106, `LOCALE=en`, 6 test posts, formbuilder installed); remove from Studio when no longer useful.
1. **Design quality**: `atelier` (architecture studio, 4 locked pages, own header and footer) was built by me alone as a test of the whole process. **The user's verdict: the design is weak and not acceptable, but the test was fine.** Do not treat it as the standard and do not polish it unasked. The next designs come from the user's **source material (screenshots, references)**: wait for it, then follow section 5a. The older `business` and `launch` sites are the plain trial set.
2. **Judge the UI with the user**: the Site templates and Header & footer pages are new and unseen by them. Likely asks: real thumbnails instead of schematics, click-to-select in the preview, inline text editing.
3. **Section variants** as fields (alignment, background style, columns); more sections (galleries, pricing, team, logos, blog/product teasers, forms).
4. **Images**: upload through NitroApi `upload-image`, a picker for the files already on the site, image fields in the editor; logo upload for the header and footer.
5. **Chrome data**: per-language editing (Studio writes the default language only), social links, footer icons, menu dropdowns; page settings in Studio (title, SEO, address change, duplicate).
6. **Theme suggestion**: a site template may carry `brand`; the Site templates page offers "Apply this theme" (one click, the normal theme job); the site job itself still never changes the theme. The old `GET /about returned 404` verify failure was caused by my own cleanup deleting the Cms `about` page on test1 (a fresh project passes); the check list still expects `/about`, so deleting that page makes the theme job's verify fail.
7. **Quality of life**: undo for section operations, "restore sample content", syncing a newer library version into a project (partials are project-owned: a guided diff), more than one language for sample content.
8. Unit-style tests for `nitro/library.js` and `apply.js` (contract failures, `resolveLayout`, `composeFields`, `planPage`); today the checks are `npm run check:library` and the job verify steps.

## 5a. The working process for a designed site (as tested with `atelier`)

Use this in the next session. A *designed site* is one site template (`design/sites/<id>.json`) plus what it needs.

1. **Brief**: get the user's references (screenshots, links) or a stated style. Without them the result is generic (that is what happened with `atelier`). Decide: pages, locked or composed, header/footer, a suggested theme (`brand`).
2. **Pictures**: SVG sources in `design/assets/src/<name>.svg` (with `width`/`height`), rendered to PNG by `node modules/nitrocode/design/assets/build.mjs <name>` (headless Chrome); PNG only in views and sample content, referenced as `/assets/nitro/<name>.png`. Neutral tones so any primary colour works. Real photography is better when the user supplies it.
3. **Chrome**: `design/chrome/header-<id>.php`, `footer-<id>.php` + an entry in `chrome.json`. Keep the data contract of the existing ones (`$header->value` via `CmsSiteChromeSettings::resolve`, `$footer->value` already resolved) and the `data-nitro-chrome` marker.
4. **Page templates**: `design/templates/<id>/template.json` (+ `view.php` when locked). A locked block = `{key, name, group, wire, fields, values}`; the view reads `$data-><key>_<field>->value-><sub>` (objects) or `->items` (lists), every block root has `data-nitro-section="<key>"` and `id="nitro-<key>"`. Every visible word is a field with `{fa, en}` sample values. Tokens only, logical properties (RTL), `w-if`/`w-for`.
5. **Site template**: pages, menu titles, chrome ids, CTA, footer data, `theme` and `brand` (flat Brand & theme input).
6. `npm run check:library` (contracts and advice), then try it on a **scratch project**, never on the user's own: create one (`POST /api/projects {short_name, full_name, type:'nitrocode'}`, start it with `POST /api/projects/:id/start`), apply the suggested theme (`POST /api/modules/nitrocode/projects/:id/theme` with the `brand`), then `POST .../design/site {site, title}`. The jobs verify every page (200, section count, every class in the built CSS, chrome markers).
7. **Look at it**: headless Chrome screenshots at 1440 wide (RTL `fa` and, with `LOCALE=en` in the scratch project's `.env` plus pages created from the templates, LTR) and at 390 wide; crop long screenshots with PIL. A locked view is project-owned: to test a *changed* view on an existing project delete its `Nitro<Page>.php` first, then re-apply the site (the same-template re-apply keeps the file on purpose).
8. Clean up what you created for the test (extra pages, `.env` changes) and write what was learned here.

State of the scratch project: project 6 `anglelab` (port 8101, database `anglelab`, `LOCALE=en` in its `.env`) holds the `angle` site (5 pages) with the formbuilder plugin and a published `contact` form (one test answer was submitted), has the matching theme applied, Console 2.4.0 and the `insight` plugin 1.2.5 (its packages `rrweb`, `rrweb-player`, `simpleheat` are in `package.json`; used to test `npm_deps`). Project 4 `atelierlab` was removed from Studio on 2026-12-19 (its folder and database stay; never drop them unasked). Remove project 6 from Studio when it is no longer useful.

**Open design questions to settle with the user** (they decide the next designs): how photographic or illustrated the pictures should be, how much the header/footer may differ per site, whether sections of a locked page should become reusable "blocks" shared between templates (today locked views are written per template, so common parts such as the closing call to action are duplicated), and whether a contact form (needs a form backend) is wanted.

## 6. How to run and test

- User's environment: `npm run dev` (API on 4600, Vite UI on 5180). Project 3 `Test2` ("shahtest", port 8100), project 5 `test3` and the user's `buis` are the user's own: do not apply sites, themes or plugins to them unasked. Project 6 `anglelab` (port 8101, database `anglelab`, folder `../PHP/WebriumStudioProjects/anglelab`) is the scratch project (see end of section 5a); it can be removed from Studio at any time (its folder and database stay).
- Isolated test: `STUDIO_DATA_DIR=<tmp> STUDIO_PORT=4950 node --disable-warning=ExperimentalWarning server/index.js`; CLI on the same data:
  `STUDIO_DATA_DIR=<tmp> node --no-warnings cli/studio.js job run nitro-design-apply --param projectId=<id> --param page=home --param template=starter`.
- UI checks were done with headless Chrome driven over the DevTools protocol (clicks, typing, mouse drag); screenshots with `--screenshot`.
- Test leftovers: none that matter (the `themetest` database was dropped at the user's request on 2026-12-15; the temporary Studio data dir in the session scratchpad is disposable).
