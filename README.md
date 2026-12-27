# Personal Portfolio - Leonardo Balestere

[![Angular](https://img.shields.io/badge/Angular-22-DD0031.svg?style=flat&logo=angular&logoColor=white)](https://angular.dev/)
[![Sass](https://img.shields.io/badge/SCSS-CC6699?style=flat&logo=sass&logoColor=white)](https://sass-lang.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)

## 📌 Overview
This repository contains the source code for my personal portfolio, designed to showcase my expertise as a Software Engineer specializing in scalable backend architectures (.NET) and modern frontend development.

The application is a high-performance Single Page Application (SPA) built with a mobile-first, bento-style layout, focused on fast load times, semantic structure, and clean code principles.

**Live Version:** [leonardobalestere.dev](https://leonardobalestere.dev)

### ✨ Features
* **Bilingual (PT/EN):** all content is available in Portuguese (default) and English, switchable at runtime with the preference persisted in `localStorage`.
* **Dark & Light themes:** design-token based theming (CSS custom properties), toggleable and persisted across visits.
* **Mobile-first responsive design:** a single codebase that scales from a 390px stacked layout up to a 12-column bento grid on desktop.
* **Signal-based reactivity:** standalone components powered by Angular Signals (`signal`, `computed`, `effect`) — no external state library.

## 🚀 Tech Stack
* **Framework:** Angular 22 (standalone components, Signals)
* **Styling:** SCSS with design tokens (CSS custom properties)
* **Typography:** Space Grotesk, Manrope & JetBrains Mono (Google Fonts)
* **Deployment & CI/CD:** GitHub Actions & Azure Static Web Apps
* **Code Quality:** Prettier and strict TypeScript configurations.

## ⚙️ Local Development
Requires Node.js and npm (the version in `packageManager`).

```bash
git clone https://github.com/leonardobalestere/leonardobalestere.dev.git
cd leonardobalestere.dev
npm ci
npm start          # ng serve, development configuration, http://localhost:4200
npm test           # Vitest
npm run build      # production build in dist/portfolio/browser
```

### Environments
The funnel (`/funnel`) reads its settings from `src/environments/`, swapped by the Angular configuration in use:

| Configuration | File | API | Owner sign-in |
|---|---|---|---|
| `production` (`npm run build`) | `environment.ts` | `https://api.jobfunnel.leonardobalestere.dev` | Cognito Hosted UI, code flow with PKCE |
| `development` (`npm start`) | `environment.development.ts` | `http://localhost:5024` | the API's `POST /dev/token` |
| `localstack` (`npx ng serve -c localstack`) | `environment.localstack.ts` | `http://localhost:5024` | Cognito emulated in LocalStack, code flow with PKCE |

Without a signed-in owner, the funnel reads the API anonymously, and the API answers with its demonstration Tenant (16 fictitious Opportunities, job-funnel's ADR 0008). The demonstration is read-only (the API refuses anonymous writes with 403) and limited to 60 requests a minute per address (429 beyond, and the board asks the visitor to wait a minute). Tokens are kept in `sessionStorage`, so they are per tab and end with it.

### Funnel against the local API
The funnel needs the [job-funnel](https://github.com/LeonardoBalestere/job-funnel) API running locally first. How to start it is in job-funnel's README (plain local run) and in its `infra/local/README.md` (with the Cognito pool emulated by LocalStack).

With the plain local API running:

```bash
npm start
```

Open `http://localhost:4200/funnel/login` and click **Sign in**: the API issues an owner token, valid until it restarts, and the board reads and writes your local database.

With the LocalStack setup running, to work on the real sign-in flow:

```bash
npx ng serve -c localstack
```

**Sign in** goes to the LocalStack Hosted UI; sign in as `owner@example.com` with the `OWNER_PASSWORD` set in job-funnel's `.env`, and `/funnel/signed-in` exchanges the code for the token.

### Funnel API contracts
The funnel's request and response types come from job-funnel's OpenAPI contracts, as its ADR 0011 asks. `contracts/funnel-v1.json` is a committed copy of the Funnel API's `/openapi/v1.json` (the `openapi-funnel-v1` artifact of job-funnel's CI) and `contracts/catalog-v1.json` of the Catalog API's (`openapi-catalog-v1`); `src/app/funnel/data/funnel-api.contract.ts` and `catalog-api.contract.ts` are generated from them with `openapi-typescript`. A change that breaks a field the board reads fails `npm run build`.

```bash
npm run funnel:contract                   # copy Funnel's /openapi/v1.json from http://localhost:5024 and regenerate the types
FUNNEL_API_URL=https://... CATALOG_API_URL=https://... npm run funnel:contract   # from other APIs; Catalog only when CATALOG_API_URL is set
npm run funnel:contract -- --funnel funnel.json --catalog catalog.json            # from files, such as the CI artifacts
npm run funnel:contract -- --types-only   # regenerate the types from the committed copies
```

A posting added by hand goes to Catalog (`POST /v1/postings`, on the same host as Funnel in production); the Opportunity appears once Funnel consumes `PostingCataloged`, about a second later, and the form waits for it by re-reading the list. job-funnel's `docker compose` runs Funnel alone, so adding a posting by hand against a local API needs Catalog running too.

`package.json` overrides `openapi-typescript`'s TypeScript peer range (`^5`) with this project's TypeScript 6; it only uses TypeScript to print the generated file.

### Production
`environment.ts` points at the API's public address (`terraform output api_hostname` in job-funnel's `infra/base`) and signs the owner in through the Cognito Hosted UI with the values of `terraform output sign_in` (Hosted UI, client id, callback and sign-out URLs). **Sign out** also ends the Hosted UI session through the pool's sign-out URL, so the next sign-in asks for the password again. The API allows only this site's origin (`personal_site_origin` in Terraform), which is also the callback's origin; PR previews can't call it.

### Known gaps
* The dashboard and the workspace header show sample numbers, labeled as such: the Dashboard service that will serve them does not exist yet. Job counts on the dashboard come from the API.
* The API's list carries no transition history, so each card's history is rebuilt from its creation, application and last update dates.

## 🏗️ Architecture & Project Structure
The application follows a modular, component-per-section architecture with all content centralized in a single typed data source:

```text
src/
 ├── app/
 │    ├── funnel/        # Job funnel: login, kanban, dashboard; data/ talks to the API
 │    ├── components/    # One standalone component per section
 │    │    ├── header/   # Sticky nav, mobile menu, PT/EN & theme toggles
 │    │    ├── hero/     # Bento hero (intro, availability, education)
 │    │    ├── stack/    # Skills grouped in 8 categories
 │    │    ├── experience/
 │    │    ├── projects/
 │    │    ├── contact/
 │    │    └── footer/
 │    ├── data.ts        # Typed bilingual content (Record<Language, Content>)
 │    ├── language.ts    # LanguageService (signal + localStorage persistence)
 │    ├── theme.ts       # ThemeService (dark/light, signal + persistence)
 │    └── app.ts         # Root component composing the sections
 ├── environments/      # Per-configuration API and sign-in settings
 ├── styles.scss         # Design tokens (dark/light) and shared layout
 └── index.html          # Fonts, meta and PT-BR defaults
```

## 🔄 CI/CD Pipeline
GitHub Actions builds the production configuration (`npm ci`, `npm run build`) and deploys `dist/portfolio/browser` to **Azure Static Web Apps**: every pull request gets a preview environment, closed with the pull request, and every push to `main` goes live. SonarQube Cloud analyses each pull request.

## 📄 License
This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
