# İş No search on Malzeme Takibi

Handover note for feedback #14 (issue #283), which asks for a job-number
search/filter on **Malzeme Takibi**. Taken from the code on 2026-12-02.
No behaviour is changed by this note; it records what the screen already does
so the request can be closed or re-scoped.

## What is already there

`web/src/pages/manufacturing/material-tracking/MaterialTrackingPage.tsx`

With no job picked, the page shows the **İş Seçin** panel holding a `SuggestField`
labelled **İş No** (placeholder `İş no veya iş adı yazın…`, search icon). It
autocompletes over every job order — completed and cancelled included, via
`useJobOrderOptions({ includeAll: true })` — matching case- and accent-insensitively
on both job no and job title. Enter applies whatever was typed even when nothing is
highlighted, so a partial entry works. The pick lands in the URL as `?job=`, and the
whole page then scopes to that job (İş Emri stock, its çıkış talepleri, its
undelivered planning lines).

`web/src/pages/manufacturing/material-tracking/pull-requests/PullRequestsPage.tsx`

The **Talepler** table under the picker (`PullRequestsList`, shared with the
İmalata Çıkış Talepleri page) carries an **İş No** filter pill — `{ type: 'text',
key: 'job_no', suggestions: 'jobOrders' }` — wired to the `job_no` query parameter.
It combines with the other pills rather than replacing them, every apply passes
`page: '1'`, and the table's count follows the filtered set. The free-text **Arama**
box also covers job no (`Talep no, hedef, iş no, ürün...`).

Both paths are covered by tests: `MaterialTrackingPage.test.tsx` (typing a job no
into the İş No box and pressing Enter scopes the page) and
`PullRequestsPage.test.tsx` (the `job_no` parameter reaches the request).

## What is not there

Once a job *is* picked, none of the three panels (`jobPanels.tsx`) passes the
`DataTable` `filters` slot, so there is no search box for finding one item inside
that job's İş Emri stock list. If the report means "I picked the job, now let me
search within its materials", that is the gap — but it is not what the issue's
acceptance criteria describe.
