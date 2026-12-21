# Publication and newsroom operations

## Release sequence

Apply the reviewed migration in the development database before previewing the web changes. Use only the confirmed sfi-dev project for development. Verify the anonymous company view, expired permissions, staff role checks and audit history before a separate production release. The migration creates views and a release function. It grants no content rights and publishes nothing.

## Publication centre

At /admin/publications an analyst or editor can compare FY2021–25 records with publicly readable statements. A year on file can still have incomplete lines. Expand a company to see individual statements. Check outstanding documents in the documents desk. Display rights, collection, redistribution and AI processing are separate permissions.

Review every draft and citation in Editorial. The batch contains the oldest 50 eligible original articles and analyses. AI-assisted items, corrections and videos stay in individual review. An explicit confirmation submits the reviewed set together. A changed draft, removed citation, missing rights or failed publication rolls the whole transaction back. Refresh the register after a connection failure before trying again. Announcements have a separate desk. Approved financial statements appear through the existing display checks and are never force-published here.

## Offline PDF intake

Use a restricted folder outside version control. Keep the source document, original URI, actual retrieval time and applicable permission with the packet. The packet extraction time is distinct from retrieval time. Use a resource-limited worker for untrusted PDFs.

~~~powershell
$env:PYTHONPATH = "workers/collectors/src"
& workers/collectors/.venv/Scripts/python.exe -m sfi_collectors.pdf_batch exports/incoming exports/review --authorised
~~~

For blank image pages, install the worker's ocr extra and Tesseract on the worker PATH, then add --ocr. Inspect mixed text and image pages manually. Limits are 64 MiB, 1,500 pages and five million extracted characters per document. Inspect every failure and page marked needs_scan_review. Check numeric columns against the original, including note references, comparative years, negative signs, units, group basis and restatements. Transfer verified candidates through the financial desk. JSON packets have no approval authority. Repeated runs skip existing packets. Keep immutable copies of corrections.

## Speech review and editions

Open /admin/newsroom for browser-only scanning. Use the time of delivery in Lagos. Read the entire transcript before relying on an excerpt. The first 50 matches are shown. The selected passage is separate from the worksheet of reviewed events. A keyword match suggests a question for an editor. It cannot establish a new company exposure.

For a scheduled local intake, have an authorised source process deliver UTF-8 JSON files to a private folder. Required fields are speaker, source (HTTPS), deliveredAt and retrievedAt (ISO timestamps with offsets), and transcript (up to 100,000 characters). Run the following from the repository root after delivery.

~~~powershell
node scripts/newsroom-inbox.mjs exports/transcripts exports/pending-speeches --authorised
~~~

Each distinct version produces a pending packet for the next edition. Review corrections against previous packets. No scheduler or source subscription is installed. Keep the input and output folders separate. Live feeds require their own approved adapters and switches.

Review the source in /admin/documents. Record the pending event in /admin/ai-events and separately submit each company connection with its supporting page. The newsroom reads the reviewed map with the current user's entitlement. Worksheets use the selected edition date as a heading and may include older events as background. Confirm freshness manually. The AI check sends only the question through the existing audited retrieval path. Generation remains disabled pending provider and governance approval. Generated drafts require /admin/ai-briefings review. Create an article with a company association and citations in /admin/editorial. Check the public company page after publication.
