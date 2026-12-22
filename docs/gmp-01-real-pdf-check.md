# GMP-01: historical PDF check

This opt-in check runs the real application and Chromium PDF renderer against a newly created, synthetic PostgreSQL database. It creates a batch with the effective MBR v1, prints it, changes the product name through a CHANGE request and independently approved MBR v2, reprints pages 1–2 of the old batch, then issues and prints a new batch.

Prerequisites: a development build (`npm run build`), Chromium, `pdftotext` and `pdfinfo` from poppler-utils, and a dedicated local PostgreSQL server. `TEST_DATABASE_URL` must be an administrative connection to that **temporary server**: the script creates and drops its own database there. Never point it at a shared or production server.

```bash
NODE_ENV=production CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium \
  TEST_DATABASE_URL='postgres://ebpr_ci:synthetic_password@127.0.0.1:55439/postgres' \
  PDF_AUDIT_OUTPUT=/tmp/ebpr-gmp01-pdf npm run test:gmp01-pdf
```

The command fails if the old reprint changes its product name, batch number, MBR version, or requested page content, or if its controlled serial does not differ from the original. It also checks the new name and version on the new batch PDF. Page content is compared as extracted Unicode text after whitespace normalization and removal of the copy-specific trace line; PDF bytes and print timestamps are not compared. `metadata.json` records the checkout SHA and synthetic document identifiers. The three PDFs remain in `PDF_AUDIT_OUTPUT` for QA review. If Persian text cannot be extracted, the command fails and the PDFs are retained for rendering and manual QA review.

The original verification on SHA `cf65278af129353c4094af84033b47b221a227d5` passed all 17 PDF checks. The old original had 17 pages, old reprint had only requested pages 1–2, and new original had 17 pages. The original and reprint serials were `COT5030201-C01` and `COT5030201-C02`. This check adds no application logic or migration.
