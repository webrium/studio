# Platform roadmap (draft)

Status: **first draft for the product owner to edit**, written 2026-12-19. Nothing here is decided yet.
The product is international and English-first; the founders are in Canada. Competitors, positioning and startup
potential: `docs/market-analysis.md`.

## 1. The idea

Turn WebriumStudio from a local, single-user tool into a hosted service: a visitor signs up, opens the builder from their
dashboard, picks a ready-made template, and gets a working NitroCode site (Cms admin panel included) in a few clicks.
Sites run in containers (Podman) on our servers. A free trial runs for a limited time (for example 7 days) or with limits;
a paid plan keeps the site online, adds a custom domain and lifts the limits. An in-site assistant makes changes through
the site's APIs (NitroApi).

**What it is called:** a *hosted website builder*: a SaaS website builder (no-code), with managed hosting.
With the assistant, an *AI website builder*. Technically: a multi-tenant platform with one container per site.

## 2. Brand and domain

Proposal: a **separate brand and domain** for the service. `webrium.dev` stays the framework's home: its audience is
developers, the service's audience is business owners without technical knowledge (different message, pricing and
support). `webrium.dev` links to the service ("Built on Webrium"); one account for both sites (SSO) is optional.

Open: the name and the domain. The service UI is English; templates are English first, some also Persian or other RTL languages.

## 3. Competitors

| Group | Services (details in `docs/market-analysis.md`) | Notes |
| --- | --- | --- |
| Global site builders | Wix, Squarespace, Webflow, Framer, WordPress.com, Hostinger Website Builder | large template libraries, visual editors, big brands |
| AI site builders | Durable, 10Web, the AI modes of Wix and Hostinger | a site from a prompt; often no code export |
| Agency / white-label | Duda, 10Web (white label) | agencies build sites for clients |

To check before deciding: current prices and features of each (they change often).

## 4. Our advantages and disadvantages (after a full implementation)

**Advantages**

- **No lock-in**: every site is a real Webrium project; the owner can export it (zip with `vendor/`) and host it anywhere
  or hand it to a developer. Most builders do not allow this.
- **A developer escape hatch**: site-specific code goes into the site's `client{name}` plugin; templates are real code
  (PHP views + free Tailwind), not a closed widget set.
- **API first**: NitroApi with scoped tokens is a safe base for the assistant and for integrations.
- **Multilingual and RTL from the same template** (English first; Persian and other RTL languages as an add-on).
- A plugin ecosystem (`org-plugins`: forms, analytics, ...) that grows with the framework.

**Disadvantages and risks**

- Small template library and no brand recognition at the start.
- The editor is section-based, not free-form like Wix or Framer.
- Fewer features out of the box (shop, booking, marketing tools, app market).
- One container and one database per site costs more than the giants' shared rendering: density and idle sites matter.
- Operations (security, uptime, backups, updates, abuse, support) fall on a small team.
- Updating thousands of sites is harder because copied template files belong to each project.

## 5. Shared `vendor/` and `node_modules`

Yes, with two rules:

- **`vendor/` in a versioned base image** (or a read-only volume), mounted at the same path in every site container
  (for example `/app/vendor`). Composer's autoload files use paths relative to the project, so one copy serves every
  site **as long as all sites have the same `composer.json`**. Consequences: the image holds the union of the Composer
  packages every offered plugin needs; installing a plugin never runs `composer require` on a site; a new framework,
  Cms or package version is a new image tag, and sites move to it in a controlled migration.
- **`node_modules` is not needed at runtime**: only the build (Vite + Tailwind) uses it. It lives in a shared **builder
  image** with the union of the npm packages the plugins declare (the `npm` field, Console 2.4.0). The build still runs
  per site (Tailwind scans each site's own files), as a short job in that image; Vite's cache goes outside the shared
  folder. The built CSS and JS go into the site's `public/build`.

Result: each site keeps only its own files (`app/`, theme, uploads, `.env`) and its database; tens of MB instead of
hundreds, and a build in seconds instead of an install.

## 6. Architecture (target)

- **Control plane** (the service): accounts, plans and payments, projects, a job queue, the builder UI, the admin console.
  Its own database (MySQL or Postgres instead of SQLite).
- **Workers**: run the jobs (create site, apply template, install plugin, build, backup) in containers, never on the host.
- **Site runtime**: one rootless Podman container per site from the base image (PHP-FPM or FrankenPHP), with CPU, memory
  and disk limits; one database and database user per site; no shell for users.
- **Edge**: a reverse proxy with automatic TLS (for example Caddy): `<site>.<our-domain>` for every site, custom domains
  for paid plans; a "suspended" page for expired trials.
- **Idle sites sleep** (stopped container, started on the first request) so trials cost little.

## 7. Roadmap

Each phase ends with something usable. Phases 1 and 2 are useful on their own, even if the service never launches.

| Phase | Goal | Main work |
| --- | --- | --- |
| 0. Decisions | know what we build | positioning (see `docs/market-analysis.md`, section 5), brand and domain, plans and prices (hypothesis), the first 3 to 5 templates, legal terms, company in Canada |
| 1. Template library | content worth paying for | more designed sites in the style of `angle` (the current work), per-language sample content, image upload, page settings (SEO, address) |
| 2. Studio on a VPS (agency mode) | we build client sites with it ourselves | login for Studio, production mode for sites (not dev), deploy to a domain with TLS, backups; finds the rough edges before strangers do |
| 3. Containers | one site = one container | base runtime image with shared `vendor/`, builder image with shared `node_modules`, jobs run in workers, per-site DB, resource limits, sleep and wake, proxy + TLS + subdomains |
| 4. Multi-user | strangers can sign up | accounts (SSO with `webrium.dev` optional), user dashboard, a simple wizard UI (template, name, colours, logo) separate from the console UI, per-user quotas, audit log |
| 5. Plans and billing | the service earns | trial clock, suspend / resume / delete, limits per plan (sites, pages, storage, plugins), payment gateway, invoices, custom domains, export as a paid feature |
| 6. Operations | it stays up | monitoring and alerts, central logs, automatic backups and restore, controlled platform updates (image tags, migrations), abuse handling (phishing, spam), a security review |
| 7. Assistant | changes by chat | an assistant that only calls NitroApi tools (text, sections, pages, forms, colours) with scoped tokens; quota per plan; every change logged and undoable |
| 8. Beta and launch | real users | closed beta with invited users, feedback, then a public launch |

## 8. What the current Studio already gives us

Project creation pipeline (resumable jobs), plugin install with dependencies (Composer and npm), brand colours and theme,
Nitro Design (pages, sections, editor), site templates with chrome, forms, motion and theme views, NitroApi integration,
export. What must change: it is single-user and local, runs Composer/npm/PHP on the host, runs sites in dev mode, keeps
state in SQLite, and its UI is a developer console.

## 9. Open questions

- Positioning: agencies (white label), small businesses, or both; payment provider (for example Stripe).
- Trial model: time limit, feature limits, or both.
- Do paid users get code export, and from which plan?
- Do we offer shop features (an e-commerce plugin) at launch or later?
- Our own servers or a cloud provider; one VPS or several from the start.
- Who handles support.
