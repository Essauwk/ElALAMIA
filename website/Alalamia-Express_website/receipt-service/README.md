# Local receipt processing and Customer Data Center

## Install and start on Windows

Use 64-bit Node.js 24. From the repository root in PowerShell:

```powershell
npm.cmd ci
Copy-Item .env.example .env.local
# Edit .env.local if a reviewer workspace or custom retention is needed.
npm.cmd run dev
```

If .env.local already exists, keep it and add only the new settings. The first dependency install downloads Tesseract.js, its bundled WebAssembly runtime and the Arabic and English model packages, plus Sharp's platform binaries. No separate native Tesseract installation, Maps key, subscription, or cloud OCR account is needed. The first receipt copies the bundled models into the receipt data directory. OCR then runs offline with `ara+eng` in a Node worker.

`ALALAMIA_RECEIPT_REVIEW_KEY` is a separate local reviewer credential of at least 16 characters. Set a strong random value in the ignored .env.local, restart, and enter it only in **Customer Analytics → Open Customer Data Center**. Without this setting, identifiable reviewer endpoints are disabled. Restaurant operators submit receipts using their normal restaurant access code. Internal review screens mask phone numbers by default and hide raw OCR text behind an explicit disclosure.

## Processing and persistence

- PNG, JPEG and WebP must pass signature checks, a full decode, and dimension checks (64–6000 pixels per side and at most 18 megapixels). The encoded image limit is 4 MB of decoded bytes. Upload and retry attempts are limited to ten per minute per restaurant and share a bounded work queue.
- Sharp applies EXIF orientation, grayscale, contrast normalization, median filtering and resizing. Tesseract applies automatic rotation correction where available. Review shows OCR text, elapsed time, confidence estimates, warnings and original versus corrected values.
- An independent SQLite database at `.runtime/receipts/customers.sqlite` holds receipt metadata, extraction results/runs, review history, customer and address records, tenant relationships, dispatch order references and audit events. The operations database consumes approval, the receipt ID, and the validated COD amount needed for posting.
- Original images are separate private files. Authorized image requests deliver a metadata-stripped PNG over the scoped API. Nothing in that directory is served statically. Old mock receipt metadata is imported but its fabricated extraction is discarded. Existing dispatch orders remain in the operations store.
- A normalized Egyptian mobile number can identify a customer within a single restaurant. A matching name alone never causes a merge. Address matching normalizes whitespace and case. No tracking or dispatch snapshot contains the extracted address, name or phone.
- A receipt's images, OCR text, corrections and review history expire after seven days by default. Set `ALALAMIA_RECEIPT_RETENTION_DAYS` to an integer from 1 to 365. Purge runs at startup and once per minute. Deletion removes linked customer/address records that are no longer referenced. Order history remains in dispatch. Audit metadata has a separate 90-day cleanup window. Analytics cover retained records.

## Measured synthetic examples

A local test run processed generated English PNG, Arabic JPEG and bilingual WebP receipts. All three produced customer phone `+201100000023` and total EGP `125.50`, excluding the restaurant contact number. The English fixture produced `Test Recipient` and `Demo Street, Nasr City`. The Arabic and bilingual fixtures produced `أحمد تجريبي` and `شارع تجريبي مدينة نصر`. Tesseract reported page confidence scores of 94, 92 and 92. These are engine confidence estimates from three clean synthetic fixtures. They are not accuracy measurements for production receipts.

Always verify key values against the original. Arabic OCR can reorder bidirectional dates and numbers, and local preprocessing may not recover a blurred or distorted receipt. Parsing is label-based. Missing or ambiguous values stay empty. The test-only synthetic provider and generated fixtures are never wired into the running backend.

## Production privacy requirements

Before processing live receipts, establish an appropriate lawful basis and verify that each participating restaurant is authorized to share the data for delivery. Document the purpose, data flow, retention policy, access decisions, and request channels for correction and deletion. Limit reviewer access to trained staff with individual identities, scoped roles, and revocable credentials. Configure encryption at rest and in transit, secure backups, protected audit storage and monitoring, and deletion procedures that cover backups and replicas. Review the applicable privacy obligations with qualified local advisers before launch.

This MVP uses Loopback HTTP, a local shared reviewer key, and filesystem permissions. It provides no bulk customer lookup, profiling or export endpoint. The application logs contain no receipt text or customer data. Use synthetic receipts in this development workspace.
