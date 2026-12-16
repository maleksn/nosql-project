# Daroub | MongoDB handoff

The files in module/ are a supplied slice of the existing shared prototype. Identify that baseline in the pull request. Keep your review, new implementation and test evidence distinct from the supplied work.

## Review
Review the two-document bundle transaction and the conditional booking state update. Trace profile creation, indexes, and visitor interface.

## Suggested contribution
Evaluate a compound index for the top-three reviews query on site, rating, created and _id. Compare explain("executionStats") before and after, including examined documents and sort stages. Keep the index only if justified. Test duplicate reviews and separate tour and stay ratings.

## Workflow
1. Extract the archive outside the Git checkout. Start a fresh clone of https://github.com/maleksn/nosql-project after the documentation reset. Avoid force-pushing or overwriting a teammate's branch.
2. Create a branch named feature/mongodb. Copy the contents of module/ to the repository root, preserving paths and dotfiles. Keep TASK.md outside the checkout. Each member has a different file set.
3. Review the supplied files and record any baseline import separately from your changes. Explain your actual contribution and test results in the pull request. Coordinate edits outside this list with the other owners.
4. A single package needs the other three to run. Use the integrated checkout for end-to-end testing. Follow README.md once all modules have been assembled.

## Checks

Syntax check with Node.js if installed:

```powershell
node --check db/mongo.mjs
```

After integration run the following inside mongosh:

```javascript
db.reviews.find({site:"S1"}).sort({rating:-1,created:-1,_id:-1}).limit(3).explain("executionStats")
```

## Files
- db/init.mjs
- db/mongo.mjs
- db/users.mjs
- public/FONT-LICENSE.txt
- public/app.js
- public/credits.json
- public/extra.css
- public/index.html
- public/photos/S1.jpg
- public/photos/S10.jpg
- public/photos/S11.jpg
- public/photos/S12.jpg
- public/photos/S13.jpg
- public/photos/S14.jpg
- public/photos/S15.jpg
- public/photos/S16.jpg
- public/photos/S17.jpg
- public/photos/S18.jpg
- public/photos/S19.jpg
- public/photos/S2.jpg
- public/photos/S20.jpg
- public/photos/S3.jpg
- public/photos/S4.jpg
- public/photos/S5.jpg
- public/photos/S6.jpg
- public/photos/S7.jpg
- public/photos/S8.jpg
- public/photos/S9.jpg
- public/photos/cover.jpg
- public/style.css
- public/vazirmatn.woff2
