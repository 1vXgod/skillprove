# PROGRES — SkillProve

> Gjendja e plotë veçori për veçori, krahasuar me [vizionin](docs/VISION.md), dhe roadmap-i nga milestone 8 e tutje janë te [docs/STATUS.md](docs/STATUS.md). Ky skedar mban shënimet e punës dhe hapin tjetër.

Gjendja sipas kodit, përditësuar më 2026-11-25, 2026-11-28 dhe 2026-11-30 (Milestone 7, ridizajni, medaljet, Milestone 9 dhe puna në mobile pas saj). **CI #6** (bashkimi i PR #3) kaloi gjithçka: `@skillprove/database` 123/123 dhe `@skillprove/api` 105/105, **0 të anashkaluara**, si dhe `db:migrate:deploy`, build-i dhe testet në shfletues (`test:e2e`). Lokalisht, pa bazë testuese, 137 testet e bazës dhe të rrugëve ende anashkalohen; ato llogariten sepse i ekzekutoi CI.

## Çfarë funksionon
| Veçoria | Skedarët |
|---|---|
| Hyrja dhe regjistrimi (Clerk) | `apps/mobile/src/app/_layout.tsx`, `apps/mobile/src/components/account-panel.tsx`, `apps/web/src/app/(auth)/sign-in`, `apps/api/src/lib/auth/`, `apps/api/src/app/api/v1/webhooks/clerk/route.ts` |
| Profili im (përvoja, edukimi, certifikatat, portfolio, gjuhët, disponueshmëria) | `apps/mobile/src/app/profile/*.tsx`, `apps/api/src/app/api/v1/me/profile/` |
| Skill Passport (të vetëdeklaruara, të ndara nga të verifikuarat) | `apps/mobile/src/app/skill-passport.tsx`, `apps/mobile/src/app/profile/skill.tsx`, `apps/api/src/app/api/v1/me/skills/`, `.../me/skill-passport/route.ts` |
| Privatësia (private si parazgjedhje, kalime për detajet) | `apps/mobile/src/app/profile/privacy.tsx`, `apps/api/src/app/api/v1/me/profile/privacy/route.ts`, `.../candidates/[profileId]/route.ts` |
| Shqip dhe anglisht | `packages/shared/src/i18n/messages/sq.ts`, `en.ts`, `apps/mobile/src/app/settings.tsx` |
| Marrja e vlerësimeve, vlerësimi automatik dhe rezultati (mobile dhe web) | `apps/mobile/src/app/take/`, `apps/web/src/components/take/`, `apps/api/src/app/api/v1/me/assessments/`, `.../me/attempts/`, `packages/assessment-engine` |
| Medaljet e aftësive (ari nga 80, argjendi nga 60, bronzi nga 40, vetëm me besueshmëri ≥ 50) | `packages/shared/src/skill-medal.ts`, komponenti `SkillMedal` në të dy aplikacionet |
| Ballina e kandidatit (web dhe mobile) | `apps/web/src/components/home/`, `apps/mobile/src/app/(tabs)/index.tsx` |
| Punët dhe përputhshmëria `fit-v1` (Milestone 9): redaktori në web, lista dhe faqja e punës në mobile, ruajtja dhe ndjekja e kompanive | `apps/web/src/components/jobs/`, `apps/mobile/src/app/(tabs)/jobs.tsx`, `apps/mobile/src/app/jobs/`, `packages/shared/src/fit.ts`, `docs/jobs.md` |
| Shiriti i tab-eve me Liquid Glass në iOS 26+ (pesë tab-e), butoni i Profilit në krye | `apps/mobile/src/app/(tabs)/_layout.tsx`, `apps/mobile/src/components/ui/liquid-glass.tsx`, `apps/mobile/src/components/shell/profile-button.tsx` |
| Tab-i Kompania në mobile (vetëm për lexim): përmbledhja, verifikimi, ndjekësit, punët, vlerësimet, ekipi, ftesat | `apps/mobile/src/app/(tabs)/company.tsx`, `apps/mobile/src/app/company/` |
| Mbrojtja e të dhënave | Triggera në `packages/database/prisma/migrations/`, `test-database-guard.ts`, `.github/workflows/ci.yml` |

## Çfarë u ndërtua përtej HARTA-s origjinale
Milestone 6 (commit `df1d6f7`, një commit i vetëm me 98 skedarë) shtoi **krijimin e vlerësimeve**, me dorë ose me AI. I gjithë kodi (milestones 1–6) është gjeneruar nga Claude Code. Ekipi e ka drejtuar agjentin, ka shkruar dokumentet dhe ka bërë bisedat me përdorues.
- API: `apps/api/src/app/api/v1/assessments/`, `.../ai/jobs/`, `.../companies/[companyId]/assessments/`
- Paketat: `packages/ai` (Gemini, prompts), `packages/assessment-engine`
- Web: `apps/web/src/app/(auth)/(app)/assessments/`
- Mobile: `apps/mobile/src/app/assessments/`
- Modelet e kompanisë dhe roleve: `Company`, `CompanyMember`, `packages/permissions`

Pjesa e kandidatit që *merr* vlerësime u ndërtua në Milestone 7 (shih më poshtë).

## Ridizajni dhe medaljet (gati më 2026-11-28)
Ridizajni u bë në pesë hapa, secili i kontrolluar në shfletues (i çelët, i errët, 360 px) dhe, kur prek mobile, në iPhone:
1. Design system-i i ri, logoja dhe faqja kryesore (PR #29, #30)
2. Korniza e web-it pas hyrjes (PR #31)
3. Ballina në web; tab-et, mirëseardhja dhe Ballina në mobile (PR #32, #33)
4. Skill Passport dhe marrja e vlerësimeve (PR #34, #35)
5. Profili dhe privatësia, Llogaria dhe cilësimet, vlerësimet e kompanisë: lista, gjenerimi, wizard-i dhe redaktori (PR #37, #38, #39, #42)

Medaljet e aftësive: PR #36; vlerësimet demo që arrijnë medalje me një tentativë: PR #41. Gjatë ridizajnit u rregullua një gabim në redaktor për rubrikat pa përshkrim (PR #40). Detajet janë te [docs/STATUS.md](docs/STATUS.md#design-restyle-and-skill-medals-done-2026-11-28).

## Pjesërisht gati
- **Zgjedhja e gjuhës:** në mobile ka buton SQ/EN në krye të aplikacionit (`apps/mobile/src/components/shell/screen.tsx`), para dhe pas hyrjes, dhe te Cilësimet. Hyrja vetë është ekrani i Clerk-ut pa zgjedhës të veçantë. Web nuk u kontrollua.
- **Vlerësimet me pyetje të hapura:** një vlerësim me pyetje me përgjigje të shkurtër, skenar ose detyrë praktike publikohet, por kandidatët nuk mund ta marrin, sepse vlerësimi automatik mbulon vetëm pyetjet objektive. Autorët shohin një njoftim për këtë (hapi 20); vlerësimi me AI vjen në Milestone 13.
- **Hyrja në mobile** kërkon `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`; pa të shfaqet mesazh "nuk është konfiguruar".

## Nuk është nisur
- Aplikimet (Milestone 10, plani te [docs/STATUS.md](docs/STATUS.md#milestone-10-plan-decided-2026-11-30)), ftesat për vlerësime (Milestone 12).
- Ndarja e profilit sipas kompanisë: vendim më 2026-11-18 ta heqim për tani. Privatësia = dukshmëri + kalime për detajet. Mund të vijë më vonë (tani milestone 17 te STATUS.md).
- Kërkimi i kandidatëve nga kompanitë, mjetet e punësimit, pagesat.

## Probleme të njohura
- Shiriti i tab-eve në iOS nuk zvogëlohet kur lëviz poshtë: në Expo Go nuk arritëm ta bëjmë të funksionojë (testuar në iPhone më 2026-11-30). Shih [docs/design-system.md](docs/design-system.md#known-limitation-the-tab-bar-does-not-shrink-on-scroll).
- Ekranet mobile nuk kanë teste automatike. Të gjitha kontrollet me dorë në telefon u bënë në një iPhone (iOS, Expo Go); Android nuk është verifikuar.
- Baza e zhvillimit (Neon `main`) ishte 2 migrime prapa (`20261104120000_candidate_interests_technologies`, `20261105100000_assessment_generation`), prandaj skeda Profili jepte gabim 500 në web dhe mobile. U aplikuan me `pnpm db:migrate:deploy` më 2026-11-25; `migrate status` tani thotë që skema është e përditësuar. Do të shtohet një kontroll në `/health/ready` për migrimet e paaplikuara.

## Hapi tjetër
1. ~~Bëj që 137 testet e bazës të ekzekutohen~~: u krye në CI #6.
2. Ekipi rishikon kodin kryesor (auth, profili, Skill Passport, privatësia, assessments) që secili ta shpjegojë pjesën e vet.
3. ~~Përfundo Milestone 7~~: u krye (hapat 1–21). Marrja, vlerësimi `auto-v1`, nivelet, medaljet dhe njoftimi për autorët janë te `docs/assessments.md`. Lista e plotë e hapave është te [docs/STATUS.md](docs/STATUS.md#milestone-7-plan).
   Vendim më 2026-11-25: vlerësimi në Milestone 7 është **vetëm automatik**, për pyetjet objektive. Vlerësimi me AI me rishikim nga njeriu vjen më vonë.
4. ~~Milestone 8: regjistrimi i kompanive~~: u krye (PR #49–#58). Kompania, rolet e ekipit, ftesat me lidhje, largimi nga kompania dhe verifikimi janë te `docs/companies.md`.
5. ~~Katalogu i aftësive dhe Milestone 9: punët dhe përputhshmëria `fit-v1`~~: u krye (PR #60–#68). Pas saj: Liquid Glass dhe tab-i Kompania në mobile (PR #69–#71, plus punët e kompanisë në pritje).
6. Milestone 10: aplikimet. Plani u vendos më 2026-11-30, shih [docs/STATUS.md](docs/STATUS.md#milestone-10-plan-decided-2026-11-30).

## Detyra për më vonë
- ~~**Kërkimi i aftësive pa theks**~~: u krye me zgjerimin e katalogut (2026-11-29). Shënimi i vjetër: përdoruesit shqiptarë shpesh shkruajnë "e" për "ë" dhe "c" për "ç", p.sh. "te dhena" nuk e gjen "Të dhëna". Kërkimi duhet t'i trajtojë si të njëjta (`packages/database/src/repositories/skills.ts`).
- **Variantet me disa fjalë:** "React Js" nuk e gjen React, sepse alias-et janë "reactjs" dhe "react.js". Normalizo hapësirat dhe pikat si në alias-e, ashtu edhe në kërkim.
- **Katalogu i aftësive është i vogël:** ka vetëm 35 aftësi. Zgjeroje para përdoruesve të vërtetë (më shumë teknologji, dizajn, marketing, gjuhë dhe aftësi të buta) në `packages/database/src/seed/skill-taxonomy-data.ts`.
- **Varësi me dobësi të njohura (`pnpm audit`, 2026-11-25, pas Next.js 16.4.5):** asnjëra nuk është në kodin që u shërben përdoruesve. Të gjitha vijnë nga mjetet e zhvillimit dhe të build-it. Rregulloji kur paketat prind të nxjerrin version me rregullimin, jo me `overrides` të paprovuar.
  - `effect` (e lartë, GHSA-7589-6fvf-x4pw), përmes `prisma` → `@prisma/config`. Prit një version 7.x të Prisma-s që përdor `effect` ≥ 3.22.1. Mos kalo në 8.x (shih Gotchas te `CLAUDE.md`).
  - `node-forge` (3 mesatare, 1 e ulët: GHSA-w4xr-hqv8-ch44, GHSA-6cv4-p8m7-4r25, GHSA-j8rw-jp99-435v, GHSA-6889-vf6x-f3g5), përmes Expo CLI → `@expo/code-signing-certificates`. Përditësoje me `pnpm exec expo install --fix` kur Expo ta rregullojë.
  - `glob` (mesatare, GHSA-3g3m-2fjr-6pw4), përmes `@expo/config-plugins`. Rregullohet bashkë me përditësimin e Expo-s.
  - `minimatch` (mesatare, GHSA-g3hv-75wg-m249), përmes `typescript-eslint`, `eslint-config-next` dhe paketave të Expo-s. Rregullohet kur këto të kalojnë në `minimatch` ≥ 11.0.1.
- **Versione Expo që kanë mbetur prapa (`expo install --check`, 2026-11-26):** `expo-web-browser` 58.0.7 (pritet ~58.1.0) dhe `react-native-safe-area-context` 5.10.1 (pritet ~5.11.1). Përditësoji në një hap të veçantë për varësitë, me `pnpm exec expo install --fix` nga `apps/mobile`, dhe provo hyrjen në telefon pas përditësimit.
- **`expo-network` i fiksuar në 58.0.5:** 58.0.6 ishte më i ri se kufiri `minimumReleaseAge` i pnpm-it më 2026-11-26. Kthehu te `~58.0.x` në hapin e varësive.
- **Rivlerësimi nga administratori:** një veprim për administratorin që rivlerëson tentativat me vlerësim automatik `FAILED`, pasi të rregullohen të dhënat. Kërkon rolin e administratorit (shih VISION §3).
- ~~**Modeli rezervë për AI**~~: u krye në PR #20 (`GEMINI_FALLBACK_MODELS`).
- **Dritarja e pyetjes në redaktor (web)** nuk u ridizajnua në 5f, që hapi të mbetej i vogël.
- ~~**Zgjedhja e kompanisë**~~: u krye në PR #54 (emrat e vërtetë të kompanive).
- **Fshirja e llogarisë dhe eksporti i të dhënave (GDPR):** sot fshihet vetëm profili i kandidatit; është te Milestone 16 në STATUS.md.
- **Mesazhi "Nuk ka lidhje" në telefon:** riprovoje tani që degët për offline janë në `main`.
- **Kompani pa pronar pas fshirjes së llogarisë:** kur fshihet llogaria e pronarit të fundit aktiv, kompania mbetet pa pronar (regjistrohet si `company.owner_missing` në audit). Më vonë: ngrit automatikisht administratorin aktiv më të vjetër; nëse nuk ka, mjeti i administratorit në M15.
- **ARBK dhe verifikimi i kompanive:** sot ekipi e kontrollon NUI-në me dorë në <https://arbk.rks-gov.net> (shih docs/companies.md); SkillProve nuk e lexon dhe nuk e "scrape"-on faqen. Më vonë: shiko nëse ARBK ofron një API zyrtare ose të dhëna të hapura për kontrollin automatik të NUI-së, dhe përdore vetëm nëse është zyrtare dhe kushtet e lejojnë.
- **Gjenerimi në pjesë ose me streaming:** për vlerësime të mëdha, gjenero pyetjet në grupe (p.sh. 4 për thirrje) ose me streaming, që asnjë thirrje të mos i afrohet kufirit të kohës. Grupet duhen bashkuar dhe kontrolluar së bashku (pa pyetje të përsëritura, peshat e rubrikës).
- **Test ndoshta i paqëndrueshëm:** testet e `@skillprove/api-client` dështuan një herë lokalisht më 2026-11-25 dhe kaluan kur u rinisën. Hetoje nëse ndodh përsëri.

## Milestones (emërtimet 1–5 janë të Claude-it, jo të projektit)
Në dokumente emërtohen vetëm Milestone 6 dhe 7. Pjesa tjetër është rindërtuar nga migrimet, commit-et dhe dokumentet.

| # | Milestone | Statusi |
|---|---|---|
| 1 | Themelet: monorepo, konfigurimi, CI, health, CORS | ✅ Gati |
| 2 | Baza e të dhënave: përdorues, kompani, aftësi, vlerësime, rezultate, audit, triggera | ✅ Gati |
| 3 | Autentikimi: Clerk, webhook, `withAuth`, lejet | ✅ Gati |
| 4 | Profili i kandidatit, Skill Passport, privatësia | ✅ Gati |
| 5 | Design system dhe i18n (shqip/anglisht) | ✅ Gati |
| 6 | Krijimi i vlerësimeve (me dorë ose me AI) | ✅ Gati |
| 7 | Marrja dhe vlerësimi i testeve, rezultatet e verifikuara | ✅ Gati (hapat 1–21) |
| 8 | Regjistrimi i kompanive: kompania, ekipi, ftesat, largimi, verifikimi | ✅ Gati (PR #49–#58) |

Roadmap-i nga milestone 8 e tutje (rirenditur më 2026-11-28: para M9 zgjerimi i katalogut të aftësive → M8 regjistrimi i kompanive → M9 punët, përputhshmëria `fit-v1` dhe ndjekja e kompanive → M10 aplikimet → M11 platforma mobile-first: njoftimet push, Ballina "çfarë të bësh tani", lidhja për ndarjen e Skill Passport → M12 kërkimi, kandidatët e ruajtur dhe ftesat → M13 vlerësimi me AI me rishikim nga njeriu → …) është te [docs/STATUS.md](docs/STATUS.md#roadmap), bashkë me planin e plotë.
