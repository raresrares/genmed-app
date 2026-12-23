# `genMed` v1.0 — Sprint 3 Launch, TestFlight & App Store Checklist

## 1. Question Bank Scaling (5,031 → 12,000–15,000+ Questions)
Run on `rares.stanca@fep.grid.pub.ro`:
```bash
scp factory/scale_starved_chapters.py factory/scale_bank.sbatch factory/book_page_map.json rares.stanca@fep.grid.pub.ro:~/genmed-scale/
ssh rares.stanca@fep.grid.pub.ro "cd ~/genmed-scale && sbatch scale_bank.sbatch"
```
Priority chapters targeted automatically by `scale_starved_chapters.py`:
- **Sinopsis:** Cap. 15 Etică (7 → 180+), Cap. 9 Dermato (28 → 200+), Cap. 14 Psihiatrie (39 → 200+), Cap. 12/13 Gineco & Obstetrică, Cap. 10 Pediatrie.
- **Lawrence:** Cap. 4 Sângerări (38 → 180+), Cap. 11 Hernii (46 → 180+), Cap. 8 Infecții chx (48 → 180+).
- After pulling `scaled_extra.jsonl`, re-run `build_content_v2.py` + `check_legal_scrub.py` (must exit `0` with 0 verbatim ≥16-word spans).

## 2. Physician QA & Admin Triage
- Create an admin account and set `is_admin = True` in Postgres (`UPDATE users SET is_admin = true WHERE email = '...';`).
- Open `/admin/reports` to triage student-submitted question errors (`POST /api/v1/reports`) and mark them `fixed` / `dismissed`.
- Hire 2–3 Romanian medical residents to audit Cardiologie, Diabet, Sepsis, Pneumo, Chirurgie abdominală, Pediatrie, and set `verifiedBy: "physician"`.

## 3. App Store Connect Compliance Checklist
- [x] **Guideline 5.2.1 (IP / Copyright):** 0 verbatim textbook paragraphs, `ReaderView` deleted, `/api/paragraphs` returns `410 Gone`, `check_legal_scrub.py` enforces <16-word overlap.
- [x] **Guideline 5.1.1(v) (Account Deletion):** In-app `Șterge contul definitiv` wired to `DELETE /api/v1/account` on both iOS and Web.
- [x] **Guideline 1.2 (UGC):** Unmoderated Community feed disabled for v1.0 (`AM_FEATURE_COMMUNITY = NO`).
- [x] **Guideline 2.1 (App Completeness):** `Release.xcconfig` pre-populates `COMMUNITY_BASE_URL = https://api.genmed.ro`.
- [x] **Privacy Manifest:** `PrivacyInfo.xcprivacy` updated for Email + UserID + Synced Study Content + `UserDefaults` / `FileTimestamp` required reasons.
- [ ] **Guideline 3.1.1 (IAP):** Configure `genmed_pro_monthly` (59 RON) and `genmed_pro_season` (non-renewing) in App Store Connect + RevenueCat dashboard, and set `REVENUECAT_WEBHOOK_SECRET` in `.env`.
- [ ] **App Review Notes:** Provide reviewer test credentials (`reviewer@genmed.ro` / `<strong-pw>`) with pre-activated Pro entitlement so reviewers can test UAsk AI, Cloud Sync, and full simulations immediately.

## 4. Romanian Legal & Business Launch Gate
- [ ] SRL / PFA registered + CUI & Reg. Com. published on `https://genmed.ro/termeni` and `https://genmed.ro/confidentialitate`.
- [ ] Stripe live keys + `STRIPE_WEBHOOK_SECRET` + Oblio e-Factura credentials configured in `.env`.
- [ ] Mandatory OUG 34/2014 Art. 16 lit. m checkbox enforced on web checkout (already enforced server-side in `POST /api/v1/billing/checkout`).
- [ ] ANPC SAL & SOL banners live in web footer.

## 5. Closed Beta (TestFlight + Web — 30–50 Year-6 Med Students)
- Recruit from UMF Carol Davila, Cluj, Iași, Timișoara, Târgu Mureș.
- Ship gates before public launch:
  - Question error report rate `< 2%`
  - Crash-free iOS sessions `> 99.5%`
  - LLM API cost per active user `< 15%` of ARPU
  - Verified laptop ↔ iPhone Cloud Sync with 0 data loss
