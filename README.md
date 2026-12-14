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
The backend is [job-funnel](https://github.com/LeonardoBalestere/job-funnel). In its root, put a SQL Server password in `.env` (`MSSQL_SA_PASSWORD=...`, git-ignored), then:

```bash
docker compose up --build          # SQL Server, migrations, API on http://localhost:5024
```

Here, `npm start`, open `http://localhost:4200/funnel/login` and click **Entrar**: the API issues an owner token, valid until it restarts, and the board reads and writes your local database.

To work on the real sign-in flow instead, use the Cognito pool emulated by LocalStack, as job-funnel's `infra/local/README.md` describes: add `LOCALSTACK_AUTH_TOKEN` (a LocalStack plan with Cognito) and `OWNER_PASSWORD` to the same `.env`, then:

```bash
# in job-funnel
docker compose -f compose.yaml -f compose.localstack.yaml up --build
# here
npx ng serve -c localstack
```

**Entrar** goes to the LocalStack Hosted UI; sign in as `owner@example.com` with your `OWNER_PASSWORD`, and `/funnel/signed-in` exchanges the code for the token.

### Funnel API contract
The funnel's request and response types come from the Funnel API's OpenAPI contract, as job-funnel's ADR 0011 asks. `contracts/funnel-v1.json` is a committed copy of the API's `/openapi/v1.json` (the same document job-funnel's CI publishes as the `openapi-funnel-v1` artifact), and `src/app/funnel/data/funnel-api.contract.ts` is generated from it with `openapi-typescript`. A change that breaks a field the board reads fails `npm run build`.

```bash
npm run funnel:contract                   # copy /openapi/v1.json from the API on http://localhost:5024 and regenerate the types
FUNNEL_API_URL=https://... npm run funnel:contract   # from another API
npm run funnel:contract -- --types-only   # regenerate the types from the committed copy
```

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
