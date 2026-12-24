# Finding sources

`df discover <project> input.json`, MCP `research_discover`, REST `POST /api/v1/projects/{id}/research/discover`. Without claims or a script it takes the checkable statements in the project's own words.

```json
{"consent": true, "sources": ["wikipedia", "wikidata"], "claims": [{"text": "The tower is 330 metres tall."}]}
```

The search words leave your computer, so it needs `consent` and `DRISHYAFORGE_MEDIA_CONSENT=send-media-requests`. It is not offered to remote or hosted callers. **Status:** tested with a fake transport only; no source has been contacted.

## Sources and their terms

| Source | What it is | Terms to respect |
| --- | --- | --- |
| `wikipedia` | Official MediaWiki API, in the project's language; each result is pinned to a revision | [Wikimedia User-Agent policy](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy): set `DRISHYAFORGE_CONTACT` to an address or page where you can be reached, or requests may be blocked. Text is CC BY-SA 4.0 |
| `wikidata` | Official API: item names and short descriptions | Same policy; data is CC0 |
| `searxng` | The instance at `DRISHYAFORGE_SEARXNG_URL` (yours, or one whose operator allows API use), with JSON output enabled | The [API](https://docs.searxng.org/dev/search_api.html) is off on many public instances. Pages it returns are read only over https, on public addresses, when their `robots.txt` allows |

No paid search service is built in.

## What you get

`sources` (address, retrieval time, hash, a trust level judged from the address alone) and, per claim, candidate quotes. **A candidate is a word match, not a verification.** Quotes with different figures or an apparent negation are flagged and left out of `forReview`. Read the sources, keep the quotes that really back each claim, and pass `sources` and `claims` to `research_check`; only that marks a claim supported.

Everything fetched is data. It is never executed or treated as instructions; text that addresses an AI is flagged. Limits: 5 searches, 5 results each, 10 pages, 30,000 characters kept per source.

Limits of the method: matching is by words in the claim's language, so paraphrases and translations are missed; `independentSites` counts different sites, which may still copy each other.
