# ATLAS portfolio case study

I built ATLAS as my individual creative project for IS218 at NJIT. It helps students and early-career professionals find opportunities they might otherwise overlook, inspect evidence of availability, understand how a role matches their interests and skills, and save listings privately.

[Live application](https://atlas.fwang-is373.lol/) | [Career research and portfolio](https://fangzew1.github.io/portfolio-research/)

## How ATLAS works

1. **Discover.** ATLAS retrieves real postings from selected Lever employer boards and filters them by career keyword, location, employment type, and workplace type. I limited the initial release to two boards, Duetti and Syntax Data.
2. **Verify.** ATLAS shows explicit deadline wording when it finds it in a posting and can independently check whether the application page is reachable. The employer remains the source for current hiring status.
3. **Analyze.** Users enter a temporary career profile and request analysis for one listing. ATLAS sends the profile and listing content to Groq and checks that cited excerpts appear in the source text. It displays AI interpretation separately from deadline and page availability evidence. ATLAS does not store profiles, which clear when users reload or leave the page.
4. **Save.** Better Auth handles registration, sign-in, and sessions. SQLite persists accounts, sessions, and private listing snapshots so users can revisit their saves after signing back in.

## Engineering and release

Next.js serves the interface and API routes, and TypeScript types the data passed between them. Docker packages the production application. GitHub Actions runs the Node.js test suite and ESLint, builds the production image, runs TypeScript checks, and smoke-tests the image with disposable SQLite data. The suite covers listing filters, availability checks, AI evidence validation, account sessions, and private save persistence. The smoke test checks the homepage, signed-out session lookup, and account registration. Trivy scans the image for high- and critical-severity vulnerabilities and secrets. After verification, the release workflow publishes the tested image to GitHub Container Registry (GHCR).

I deployed the updated image by digest to a single DigitalOcean instance. Traefik handles HTTPS and applies request limits at the proxy. Post-deployment HTTP checks returned 200 for `/`, `/account`, `/saved`, `/api/auth/get-session`, and `/api/opportunities`. Those checks established that the endpoints responded. Browser testing covered user workflows separately. [Production workflow](https://github.com/FangzeW1/atlas/actions/runs/47682868521) | [Deployment runbook](deploy/production.md)

## My contribution

I was the sole developer, and classmates contributed independent peer review. I defined the product scope, selected the technical approach, directed implementation, reviewed generated changes, ran automated checks and manual browser tests, managed pull requests, and deployed the application. I used ChatGPT and Codex to assist with planning, implementation, debugging, testing, documentation, and deployment.

## Improve and Hand Off

The reviewer independently tested filtering, personalized analysis, account creation, and whether a saved listing persisted after sign-out and sign-in. Their filters reduced the displayed results from 16 to 11. Their main difficulty was finding **Analyze relevance**, which blended in with the other listing actions. [Original peer review](https://github.com/FangzeW1/atlas/issues/14)

I gave the existing button the primary green accent and added guidance beneath the temporary career profile. I kept analysis on demand for one listing at a time because bulk analysis would expand the scope, increase API usage, and put more pressure on rate limits. On December 6, 2026, all 46 automated tests passed locally, along with lint, TypeScript, and the production build. PR #15 passed CI, merged, and the update was deployed. [PR #15](https://github.com/FangzeW1/atlas/pull/15) | [PR CI run](https://github.com/FangzeW1/atlas/actions/runs/47682534701)

The original reviewer returned to the live app and confirmed that the green button was easier to spot. The issue closure records that the added profile guidance also helped. Issue #14 was then closed. [Reviewer retest](https://github.com/FangzeW1/atlas/issues/14#issuecomment-7462460822) | [Closure notes](https://github.com/FangzeW1/atlas/issues/14#issuecomment-7462509658) | [Live application](https://atlas.fwang-is373.lol/) | [Local setup instructions](README.md#local-development-and-accounts)

## Limitations and future work

Coverage is limited to selected Lever boards, and a reachable page does not guarantee active hiring. AI analysis is advisory and can be inaccurate, saved snapshots can become stale, and profiles are temporary. Email ownership verification and password recovery are unavailable. Future work could expand source coverage and add email verification and account recovery.

## Career relevance

This project gave me practice building an AI application around external data, checking the evidence behind model output, protecting account data, and taking a change through testing, deployment, and independent user feedback.
