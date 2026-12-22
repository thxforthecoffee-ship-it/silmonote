# Korean learning records (retired UI)

The student and teacher pages were retired on 2026-12-22. Existing records, photo storage, database policies and record validators are preserved. The following describes the historical interface. Its versioned source and browser tests remain in Git history.

`korean.html` is a separate Korean-subject workspace. English records remain in `notes` / `score_reports`; Korean records live only in `korean_notes` / `korean_score_reports`. Existing English logic and `app-access.js` are unchanged. The existing student approval and administrator model is reused, without adding accounts or roles.

## Scope

- Students submit and revise their own exam analyses and question reflections.
- Reflections distinguish the student's remembered/pre-explanation reasoning from what they learned after reading the explanation. The explanation status must be selected explicitly.
- Record areas and learning-point tags are provisional study categories, not an expert-validated diagnostic scale. Student guesses and teacher-confirmed points are stored separately.
- Existing administrators select a student, review their records, enter independent feedback and recheck tasks/results, and move records to/restored from the Korean trash.
- A cumulative report displays stored score history, confirmed teacher-point counts, student plans and teacher feedback/recheck history. It can be printed using the browser's print/PDF function.
- Raw score, maximum score and entered grade are kept separate. No Korean grade is inferred from a score. Score percentages are not percentiles. Recorded questions are not used to infer whole-exam accuracy or ability.

## Data and access controls

`db/korean-schema.review.sql` contains the exact additive schema and protection rules. Apply it once through a reviewed migration before publishing the page. It deliberately does not modify any English table, English policy, existing user, existing administrator, or shared authentication helper.

Both new tables have RLS. Approved students can read and update only their active records and insert only for their own account. Existing administrators can review all Korean records. Teacher fields and trash fields are guarded by the database trigger, not merely hidden in the UI. Hard deletion is not granted. Record ID, ownership and submission time are immutable. A student's content revision resets the teacher confirmation status and recheck completion while retaining the historical teacher text.

The UI uses server-backed inserts and updates, not localStorage. Updates are conditional on the last observed `updated_at` value to detect concurrent changes. New records carry a stable client UUID so a repeated request cannot silently create a duplicate. A failed save leaves the form in place. The cumulative view is calculated from saved rows and labels partial pagination explicitly; it is not a separately saved report snapshot.

## Files

- `korean.html`, `korean.css`: Korean workspace and responsive/print styles.
- `korean.js`: authenticated data access, record editor, teacher review and report UI.
- `korean-core.js`: pure validation and aggregation rules.
- `tests/korean-core.test.cjs`: validation and aggregation regressions; run with `node tests/korean-core.test.cjs`.
- `tests/korean-browser.test.cjs`: synthetic-data Playwright regression, with network requests for the Supabase SDK intercepted. Run with `node tests/korean-browser.test.cjs`; set `CHROMIUM_PATH` for another locally installed Chromium executable.

The browser regression requires an environment that permits Chromium to create local sockets. A blocked browser launch is not a successful visual or authenticated-production test. Test fixtures are fictional; tests must not write real student records.

## Deployment and verification

1. Review the schema, apply it once, and verify RLS, policies, triggers and grants.
2. Run the validation and UI tests. Check that existing English/auth scripts remain unchanged.
3. Publish the new files plus the small subject-navigation additions to `main.html`, `admin.html` and `history.html`.
4. Verify the exact GitHub commit and its Pages build, then check the public page and asset responses.
5. A public URL check verifies publication only. It does not establish a real signed-in student save or a teacher review unless that flow is separately exercised with authorized test accounts.

## October 31, 2026 mock-exam form update

The existing separate Korean exam-analysis editor now includes an explicit current-format selector, chosen elective, provider, school year/status, optional reported standard score and percentile, timing/reflection, and optional per-question review cards. `korean-exam-core.js` validates this versioned JSON content. No new table, permission, credential or storage bucket is required.

- Current 2022–2027 CSAT-style mode: 45 questions, 80 minutes, 100 points; common questions 1–34 and selected subject questions 35–45. Students choose 화법과 작문 or 언어와 매체. Manual area classification can remain 미분류; the program never infers literature/reading categories from question numbers.
- For 2028+, lower grades and other exam formats, choose the explicit alternative mode and verify the actual paper. No current-format question mapping is applied.
- Grade, standard score and percentile are copied from the student's score report if available. They are never calculated from raw score. Question reviews are a selected subset and are never used to infer whole-exam or area accuracy.
- Existing legacy JSON keys are retained when editing, and old records remain readable. A feedback body marked 모아 작성 is displayed as AI learning feedback, separate from the existing human confirmation status. This marker does not set teacher_status to confirmed.

Official structure references verified October 31, 2026:
- KICE 2027 implementation plan (official education-office republication): https://www.goesn.kr/dext5editordata/2026/04/20260402_100724371_33200.pdf
- EBS official 2027 September mock analysis: https://www.ebsi.co.kr/ebs/ent/enta/retrieveEntAnlyStrdDataVw.ebs?bbsCd=B114&cookieGradeVal=high3&datNo=127095
- MOE 2028 reform: https://www.moe.go.kr/boardCnts/viewRenew.do?boardID=294&boardSeq=102385&lev=0

Additional test: `node tests/korean-exam-core.test.cjs`. Updated synthetic browser fixture exercises saving a selected-question review. A blocked Chromium launch must be disclosed, not counted as a passed browser test. No real student records are used by the fixtures.

## November 7, 2026 split entry pages

- `korean-analysis.html` opens a compact score editor. Optional reading/literature/elective earned and maximum points are recorded as scalar JSON keys, with no automatic section-allocation assumptions.
- `korean-notes.html` opens the separate question editor. Secondary reflection fields remain in a collapsed optional section.
- `korean.html` remains the cumulative report and old detail URLs keep working. All three pages share authentication, optimistic concurrency, photo and teacher-review behavior.
- Existing embedded question reviews are preserved and remain editable under the legacy-details section; new detailed reviews belong on the note page.
- No database migration, user-data rewrite or access-control change. New blank area values are not converted to zeros.
- Run `node tests/korean-split.test.cjs` plus existing Korean core/exam/simple-entry tests. Browser launch may be unavailable in restricted environments; do not count a blocked launch as a pass.
