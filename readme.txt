=== ABDS SEO ===
Contributors: abdsseo
Tags: seo, content analysis, rank tracking, schema, gutenberg
Requires at least: 6.8
Tested up to: 7.2
Requires PHP: 8.0
Stable tag: 0.15.2
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Technical + content SEO with block-level recommendations in Gutenberg, one-click migration from other SEO plugins, and optional AI on your own key.

== Description ==

ABDS SEO analyzes your site both technically and by content, and gives you concrete, actionable recommendations — down to the individual Gutenberg block, not just the meta fields.

The whole free feature set works with no account, no external service, and no API key. Optional integrations (AI, SERP data, Search Console) are strictly bring-your-own-key: your site talks to the provider you chose, with your own credentials, and never through a vendor proxy.

**Free features**

* Technical SEO audit via an internal scanner (WP_Query) — no mandatory external crawler.
* One-click migration of existing SEO data from Yoast SEO, Rank Math, and All in One SEO — nothing is deleted without your confirmation.
* Rule-based content analysis right in the editor: focus-keyword density and placement, readability, and a pixel-accurate Google snippet preview.
* Block-level recommendations in the Gutenberg sidebar — with a Classic Editor fallback (meta box + post-list SEO score column) for sites that don't use the block editor.
* Meta title / description / focus-keyword editor with a changes log for the fields the plugin owns.
* Schema (JSON-LD) validation during scanning.
* All heavy work runs asynchronously in the background via Action Scheduler, so the plugin never slows down the front end.

**Pro / Business / Agency features (a separate add-on)**

These come with ABDS SEO Pro — a separate plugin you download from your ABDS account after buying a plan and activate with your license key. This free plugin contains none of the paid code; installing that add-on is what enables the features below.

* AI assistance (BYOK): rewrite titles/descriptions and fix content issues using your own OpenAI-compatible, Anthropic, or Google Gemini key, with an enforced spend limit.
* SERP competitor analysis and content-gap detection (BYOK: SerpApi).
* Keyword volume/difficulty and backlink data before you commit to a focus keyword (BYOK: DataForSEO).
* Local rank tracking with location support, decay detection, and drop alerts.
* Local SEO: NAP consistency checker and LocalBusiness JSON-LD validation.
* Google Search Console integration (your own account) for real search-analytics-driven priorities.
* Internal-linking suggestions (orphan detection) and site-vs-site competitive analysis.
* Behavioral analytics (CRO): cookieless click/scroll heatmaps, rage-click detection, a guardrailed popup builder, and sequential meta-CTR tests. Off by default.
* Monthly white-label-ready reports and a weekly e-mail digest of the top priority actions.
* Agency: push a multi-site overview to the ABDS agency cabinet.

The free plugin is fully functional on its own; the paid tiers add capabilities, they do not cripple the free ones.

== Installation ==

1. Install and activate the plugin from the Plugins screen in wp-admin.
2. If Yoast SEO, Rank Math, or AIOSEO is active, the plugin offers a migration wizard to import your existing data.
3. After migration (or right away, if no other SEO plugin is found) the first site scan starts in the background.

No account or key is required for the free features.

== Frequently Asked Questions ==

= Do I need an API key to use the plugin? =

No. Everything in this free plugin — the technical audit, rule-based content analysis, migration, and snippet preview — works with no key and no third-party service. The optional integrations that use your own API keys (AI, SERP, DataForSEO, Google Search Console) are part of the separate ABDS SEO Pro add-on, not this free plugin (see "External services").

= What happens to my Yoast / Rank Math data when I activate ABDS SEO? =

Nothing is deleted automatically. The plugin offers to import your data via the migration wizard and only deactivates the old plugin after you confirm.

= Does the free version phone home or send my data anywhere? =

Only in one narrow, anonymous way, as of 0.9.0: opening the plugin's own Plans screen (Settings before 0.10.0) fetches the current subscription prices from the ABDS license server, so the upgrade options it shows are accurate. That request carries no license key, no site URL, and nothing else about your site — it's the same public price list anyone could load in a browser — and it's cached, so it doesn't repeat on every visit; if it ever fails, Plans just falls back to the plugin's built-in prices instead of breaking. Every OTHER third-party call — the actual license check — still only happens after you enter a license key. A free install that never opens Plans and never enters a key makes no license-related contact at all. The one other outside call is IndexNow, which is off by default and described under "External services". The paid integrations that would send data elsewhere live in the separate ABDS SEO Pro add-on, not here (see "External services").

= How are paid features unlocked and updated? =

Buy a plan, then install the separate ABDS SEO Pro add-on (downloaded from your ABDS account) and activate your license key. The paid features live entirely in that add-on — this free plugin ships none of them. This free plugin always updates from WordPress.org like any other plugin; the Pro add-on delivers its own updates from the ABDS license server once activated.

== External services ==

This free plugin contacts two third-party services, each only when you choose to use the feature that needs it: the ABDS License Server (when you activate a license) and IndexNow (when you switch on IndexNow submission, which is off by default):

* **ABDS License Server** (https://license.abds-seo.com) — contacted in two cases. (1) Opening the plugin's Plans screen (Settings before 0.10.0) fetches the current subscription prices, an anonymous public request that sends no license key, site URL, or any other site-identifying data; the result is cached, so this isn't repeated on every visit, and a failed request just falls back to the plugin's built-in prices. (2) Activating a license key (to validate it), or the ABDS SEO Pro add-on checking your license and fetching its own updates — these send your license key, your site URL, and a random per-install identifier (not derived from any WordPress secret). A free install that never opens Plans and never enters a license key makes no contact at all. Governed by the ABDS Terms of Service (https://abds-seo.com/en/terms) and Privacy Policy (https://abds-seo.com/en/privacy).

* **IndexNow** (https://api.indexnow.org/indexnow) — a protocol that tells participating search engines a page has changed. It is contacted only if you switch on IndexNow in SEO → Indexing yourself: it is off by default and is never switched on by an update. Nothing is sent from a local or staging copy of a site that is not publicly reachable. When you publish or update a published post or page, the plugin sends one request containing exactly: the address of that page (which includes your site's host name), the IndexNow key stored in this plugin, and the address of the key file at your site root (the protocol requires that file to be public so search engines can verify the key). A request that times out or is rate-limited is retried once with the same content. Nothing else is sent: no visitor data, no personal data, no license information. IndexNow's Terms of Use are at https://www.indexnow.org/terms. The service does not publish a separate privacy policy; the privacy section of those terms says the protocol's sponsors (Microsoft Corporation, Yandex N.V. and Seznam.cz) log incoming requests, including the sending server's IP address, and that these logs are kept indefinitely as administrative and research material. Documentation: https://www.indexnow.org/documentation.

Nothing else in this free plugin makes third-party network calls. The technical audit, rule-based content analysis, migration, and snippet preview all run locally, and the scanner only fetches your own site's pages (a same-site loopback request) to inspect their markup.

The optional paid integrations — AI assistants (OpenAI-compatible, Anthropic, Google Gemini), SERP/competitor analysis, DataForSEO keyword and backlink data, Google Search Console, and the agency multi-site cabinet — are **not part of this free plugin**. They live in the separate ABDS SEO Pro add-on and connect to their own services only after you enable each one there with your own credentials; those services are documented with that add-on.

== Source code ==

The JavaScript and CSS in the `build/` folder are compiled with [@wordpress/scripts](https://www.npmjs.com/package/@wordpress/scripts) (webpack). The uncompiled, human-readable sources are included in this package under `/src` (`admin.js`, `index.js`, `search-appearance.js`, `indexing.js`, `sidebar.js`, `snippet-width.js`, `style.css`). To rebuild them, run `npm install` and then `npm run build` in the plugin folder.

== Screenshots ==

1. Dashboard with the overall SEO score and the attention list.
2. Block-level recommendations in the Gutenberg sidebar.
3. Pixel-accurate Google snippet preview.
4. Migration wizard importing data from another SEO plugin.
5. Settings, organized as per-provider cards.
6. Reports overview.

== Changelog ==

= 0.15.2 =
* Added: the home page takes the site tagline as its meta description when there is no other text to use
* Added: Site Audit lists the pages published without any meta description as a separate item
* Fixed: with Polylang, the sitemap listed only the default language; sitemap.xml now lists every language
* Fixed: the sitemap stayed empty for up to 12 hours after the site was opened to search engines

= 0.15.1 =
* Added: a "Description length" setting for automatic meta descriptions, 155 characters by default
* Added: description, canonical and social tags on the blog page, the shop and category, tag and term archives
* Added: the blog page and the shop use the SEO title and description entered on those pages
* Changed: robots directives now share the single robots tag of WordPress instead of adding a second one
* Fixed: descriptions, social tags and structured data no longer contain builder shortcodes, HTML, comments or styles
* Fixed: an automatic description could be printed empty when cut after certain letters, such as Ukrainian р or є

= 0.15.0 =
* New: redirects. SEO → Indexing → Redirects holds rules of type 301, 302, 307 and 410 (gone). An old address may end in /* to cover everything below it (/blog/*), the request's query string is carried onto the new address, and a trailing slash does not matter. There are no regular expressions: they are too easy to get wrong in a way that locks a whole site into a loop. A rule that would send visitors in a circle, or through more than three redirects in a row, is refused when you save it, with an explanation.
* New: a 404 log on the same screen — the missing addresses people asked for, how often, when last and where from, sortable, with a "Make a redirect" button on every row. Crawlers that announce themselves, WordPress service addresses and image, script and style files are not recorded. The log keeps at most 1000 addresses by default (adjustable); when it is full, the least requested, longest unseen one makes room. It can be switched off and cleared.
* New: when you move a published page to the trash or delete it, the Redirects screen and a notice on the content list offer to redirect its old address. Nothing is redirected automatically.
* New: Site Audit shows a notice when missing addresses are requested often (10 times or more), with a link to the 404 log.
* Changed: the Monthly report now makes room for the comparison with earlier months that ABDS SEO Pro 0.12.0 adds. Without the add-on nothing changes.
* Changed: redirects and the 404 log are switched off while another SEO plugin is active, like the rest of this plugin's front-end output.

= 0.14.1 =
* Fixed: block recommendations in the editor sidebar are now matched to their block by the block's content fingerprint that the analysis sends, not only by a text fragment. Two identical paragraphs, or several images without text, each lead to their own block instead of the first one.
* Changed: the organization in structured data now has the same name on every page. With a valid ABDS SEO Pro licence on a Business plan or higher and a filled local-business profile, the profile's name and profile links are used on all pages (0.14.0 used them on the home page only). Address, phone, hours, coordinates and the business type still appear on the home page only. Without the licence nothing changes: the name from "Organization or person", or the site name.
* New: SEO → Indexing → Sitemap tells you when more posts and pages are published than the sitemap lists, with both numbers. It reports that the numbers differ, not why: a type or post you excluded, or a setting or plugin that narrows the list, can all cause it. Nothing is shown when they match.
* Changed: the release package no longer contains the plugin's unit-test files. The readable source of the compiled scripts stays in src/.

= 0.14.0 =
* New: one linked structured-data graph per page instead of separate, unrelated scripts. The site (WebSite), the organization or person behind it, the page itself, its author and its breadcrumb trail now reference each other by stable IDs built on the page's canonical address, so a tagged or paginated request never creates a second copy.
* New: Search Appearance → Global has an "Organization or person" section: the name, logo and profile links of who stands behind the site. Blank fields fall back to the site name and the theme's logo.
* New: the schema type chosen for a content type in Search Appearance (Article, NewsArticle, BlogPosting, WebPage, AboutPage, ContactPage, CollectionPage, ItemPage) is now what the page actually prints. Page types leave out the author and dates, which only articles have.
* New: a breadcrumb trail (BreadcrumbList) built from the real page hierarchy, or from a post's main category. Themes with their own trail can replace it with the abds_seo_breadcrumb_items filter.
* New: the home page that lists the latest posts now carries the structured data too, and a licensed local-business profile merges into the single organization node instead of becoming a second one. Search results, 404 and noindex pages print only the site entities; paginated pages print a collection page rather than an article.
* New: Site Audit reports pages with no structured data, markup that refers to items it does not describe, two sources describing the same thing, an unsupported saved schema type, and — for information only — another active SEO plugin. Nothing is ever switched off automatically.
* Changed: the "Product" schema type, offered in Content Types by earlier versions but never printed, is no longer in the list. A saved "Product" is reported by the audit and the default type (Article, or Web page for static pages) is used.
* Changed: with the ABDS SEO Pro add-on active, the block editor sidebar shows its keyword row (up to 5 keywords) in place of the single "Keyword" field.
* Changed: static pages (the "page" content type) now print WebPage by default instead of Article — an article is a wrong signal for a page that is not one. Posts and other content types keep Article. A type you chose yourself in Search Appearance → Content Types is never touched; to keep Article for pages, pick "Article" there.
* Changed: the organization name in structured data depends on the licence. On the home page, with a valid ABDS SEO Pro licence on a Business plan or higher, the name from the local-business profile replaces the name set under "Organization or person"; on every other page, and without the licence, the name from "Organization or person" (or the site name) is used. The same profile link listed in both places is printed once.
* Fixed: in the block editor, the block recommendations in the ABDS SEO sidebar stopped opening after an internal change in 0.12.3, and the panel failed instead of showing them. The panel no longer fails. Versions 0.12.3 to 0.13.0 are affected.

= 0.13.0 =
* New: every Site Audit problem now explains why it matters and how to fix it, with the list of affected pages, an Edit link for each, and a By issues / By pages switch.
* New: "SEO issues" highlight on the live site — admins can switch on an overlay that outlines the page elements with problems (missing alt text, multiple H1) and lists them in a side panel. Visitors never get any of it.
* New: IndexNow (off by default) — tells participating search engines when a page is published or updated, with a key file at the site root and a log of recent submissions. Google still finds changes through your sitemap.
* New: full LocalBusiness structured data, published when the ABDS SEO Pro add-on is active on a Business plan or higher and its local profile is filled in — business type, address parts, opening hours, coordinates, price range, service area, profile links, logo and photo.
* Changed: business markup is now tied to that licence. Earlier versions printed a basic business node (name, address, phone) from a saved profile even without a valid Pro licence; they no longer do. Nothing saved is deleted — the markup comes back the moment the licence is valid again.
* Changed: the plugin now offers mount points and extension hooks that the ABDS SEO Pro add-on 0.10.0 uses (index status, issue explanations, editor panels). On their own they render nothing.

= 0.12.5 =
* Fixed: choosing a post type in SEO → Reports and clicking Filter broke the page with "Cannot load abds-seo-reports" — the filter used a query parameter WordPress reserves for its own admin routing.

= 0.12.4 =
* New: the Classic Editor meta box now shows the same change history and one-click rollback for the SEO title, meta description, and focus keyword as the Gutenberg sidebar already had.
* New: an empty `#abds-seo-services-root` mount point above the Settings screen's bento grid, for a "Connected services" summary the ABDS SEO Pro add-on can render there. Free itself renders nothing into it; on a site without that add-on (or an older one) the root just sits there unused.

= 0.12.3 =
* Fixed: the SEO meta box's visibility rule and its script-and-style loading rule could disagree, so its assets loaded on edit screens where the box itself was never shown. Both now use one shared check.
* Fixed: collapsing "What the score is made of" could silently revert to open on the next visit. Per-user screen preferences now save through one shared store.
* Changed: the Indexing screen's sitemap check no longer treats "couldn't reach the sitemap to check it" the same as "checked, and it isn't live" — these are different facts, now shown, cached, and retried differently.
* Changed: the sitemap check's timeout is now 5 seconds, matching WordPress's own default for this kind of request (previously 3 seconds, stricter than WordPress itself with no particular reason). A timeout specifically (not a refused connection) now gets one retry with a longer timeout before being recorded as failed — always in the background or via a new "Check again" button, never by making an admin wait longer on a screen they're already looking at.
* New: a quiet check for a broken local translation — if this plugin's own translation is installed for your site's language but isn't actually being used (a known WordPress issue on some hosts), a one-time admin notice says so, without guessing at the cause.
* Fixed: the Reports page's own heading still said "SEO Audit", left over from when Site Audit and Reports were split into separate screens. It now matches the menu label.

= 0.12.2 =
* The site-identity self-heal that runs at plugin boot no longer queries the database on every page load once a site is healed — it's now gated by a version flag, matching how every anonymous frontend request is meant to cost nothing extra.
* No longer calls the ABDS SEO Pro add-on by a hardcoded function name when reconciling a shared site identity; fires a plain internal event instead, so any installed add-on (not just one specific one) can react.
* The 0.12.1 sitemap self-repair now confirms the sitemap URL itself actually returns a 200 response with XML content before switching off WordPress's own built-in sitemap or adding the `Sitemap:` line to `robots.txt` — previously it trusted that the address was registered, which was usually but not always the same thing as the address working. This does not check that the sitemap's contents are complete, only that the address itself responds correctly.
* New: a robots.txt editor in the admin (free) — edit and save custom content right from the Indexing screen, or revert to WordPress's default output. Never creates or changes a physical robots.txt file: if one already exists in the site root, WordPress serves that file directly, and the editor tells you so instead of silently doing nothing.
* Fixed: saving custom robots.txt content no longer loses the Sitemap line WordPress itself had added.

= 0.12.1 =
* Fixed: updating the plugin in place (without deactivating and reactivating it) could leave a site with no XML sitemap at all — `/sitemap.xml` returned a 404, and WordPress's own built-in sitemap stayed switched off because this plugin had already told it to stand down. The sitemap now repairs itself automatically the next time an admin opens any wp-admin page, and WordPress's own sitemap is never switched off unless this plugin's sitemap is confirmed to actually be working — a site should never end up with no sitemap at all.
* Fixed: `robots.txt` didn't declare where the sitemap lives. It now does, once the sitemap above is confirmed working.
* Fixed: the Dashboard's "needs attention" list could print a string of technical PHP warnings on sites that hadn't run a Site Audit yet. Beyond just looking wrong on screen, these warnings could also land inside the plugin's own REST responses and quietly break the admin screens that read them.

= 0.12.0 =
* New "Site Audit" screen (right after Dashboard): one button runs every technical and content check against every published page and shows results live as they come in, instead of a silent wait — a status line ("Queued, starting…", then "N of M pages checked…") updates every couple of seconds and a severity summary plus a per-issue list with real severity badges (Critical/High/Medium/Low/Notice) fill in as pages finish.
* The audit always finishes, even on pages that can't be fetched (firewall, basic auth, a slow or blocked connection): a failed fetch now gets its own "Could not fetch the page" notice-level entry and the run moves on, instead of appearing to hang indefinitely.
* If progress genuinely stalls (typically a hosting environment where background tasks start slowly), the screen shows a plain-language note suggesting you check that WP-Cron / Action Scheduler is running — the audit itself is unaffected and keeps going.
* The Dashboard's list of pages needing attention now draws from your latest Site Audit run once you've used it; sites that haven't run the new audit yet see the same list as before, unchanged.
* Renamed "SEO Audit" back to "Reports" to make room for the new "Site Audit" name above it in the menu — same screen, same data, no bug.
* Refreshed the Ukrainian translation to cover the new Site Audit screen.

= 0.11.0 =
* New "Search Appearance" screen: site-wide title/description templates and a default robots policy (Global tab), plus per-post-type, per-taxonomy, and per-archive (author/date/search) index and sitemap-inclusion controls, and a redirect for attachment pages to their parent post (System tab).
* New "Indexing" screen: a built-in XML sitemap at `/sitemap.xml` that honors every Search Appearance setting (a page or archive you mark Noindex is excluded), with a status view and a manual regenerate button; and a read-only Robots.txt tab showing your site's live file plus three checks (sitemap declared, `/wp-admin/` disallowed, no site-wide blanket block). When another SEO plugin is active, this plugin's own sitemap and robots.txt checks step aside automatically, the same way its other frontend output already does.
* **Important if you migrated from Yoast SEO, Rank Math, or All in One SEO:** the migration wizard has always carried over any noindex/nofollow settings from individual posts, but until this release those settings were stored and never actually applied on your live site. Starting with 0.11.0, they do — a post you (or the plugin you migrated from) marked noindex or nofollow will now genuinely be noindex/nofollow on the live page. If you never migrated from another SEO plugin, or none of your content was marked that way, nothing changes for you. If some was, the plugin shows a one-time admin notice with the exact number of pages affected, a link to review them by name before you do anything else, and a button to acknowledge once you've checked.
* The page `<title>` tag and canonical URL now use the same Search Appearance template settings as the meta description/Open Graph tags already did (previously the title tag itself didn't pick up a configured title template).
* Refreshed the Ukrainian translation to cover both new screens and the migration notice.

= 0.10.0 =
* New navigation: "Reports" is now "SEO Audit" (the Content-gap and rank/backlink sections you already had are unchanged, just under a clearer name), "Migration" is now "Tools", and a new "Plans" screen hosts the tier comparison, feature catalog, and "Upgrade" links that used to sit at the top of Settings.
* Editor and Author accounts can now open the Dashboard, SEO Audit, and Monthly report screens — previously these required full ABDS SEO access, even though those roles already had score/recommendation access to individual posts. Settings, Tools, and Plans remain Administrator/SEO Manager only.
* The Tools screen now uses the same card layout as the rest of the plugin, instead of its older plain style.
* Under the hood: the first pieces of a broader foundation for upcoming releases — a unified per-page policy resolver and dedicated audit-history database tables — are in place but not yet connected to anything visible; they'll power the Search Appearance and Audit 2.0 screens in the next couple of releases.

= 0.9.3 =
* Content score recalibrated against Yoast SEO and Rank Math on a real side-by-side test (same post, same content, all three plugins measuring it): our score used to land noticeably off from the other two on well-optimized content. Two real bugs were the cause — the H1 check was looking for a literal `<h1>` tag inside the post body, which standard WordPress themes never put there (the theme renders the post title as H1), so it could never pass; and the URL-slug check didn't understand how WordPress stores non-Latin (e.g. Ukrainian) slugs, so it always failed on Cyrillic content. Both are fixed, check weights were rebalanced (title and heading placement count for more than the URL slug), and three checks were added that Yoast/Rank Math already had and we didn't: image alt text, internal + outbound links, and content length. The result now lands within about 10 points of Yoast on weak, medium, and strong test content — the same corridor established Yoast/Rank Math already agree with each other on.
* New: "What the score is made of" — click to see every check the score is built from, with a plain-language label and how many points it earned, in both the Gutenberg sidebar and the Classic Editor meta box. No more taking the number on faith.
* The score and every gauge now animate: a live progress ring (updates as you type, debounced), title/description length bars that fill smoothly, and a recommendation turns green with a small transition the moment you fix it instead of just vanishing. Respects "reduce motion" system settings — all animation turns off if you have that enabled.
* New brand icon throughout the plugin — admin menu, Gutenberg sidebar panel, and the Dashboard header.

= 0.9.2 =
* Every "Upgrade plan" / "Buy" link now lands straight on the checkout page with your tier and billing period already selected, instead of a general pricing page you had to choose from again — one fewer click from "I want this" to the payment screen. The Upgrade panel also gained a currency switch (USD/UAH), and a link to compare every tier's full feature list in detail.
* Classic Editor: the meta box now has SEO title and meta description fields with the same 60/160-character guides and pixel-accurate Google search-result preview the Gutenberg sidebar already has — previously Classic Editor could only set a focus keyword, with no way to edit the title/description search engines actually show.
* Dashboard: a "Getting started" checklist for a new install — run your first audit, set a focus keyword, write your first SEO title or description, activate your license — with a progress bar. Disappears once everything is done.
* Settings: a new "Every feature" section lists what the free plugin already includes alongside every paid-tier feature, so the screen reads as a full catalog of what this plugin does rather than only upgrade prompts.
* Reports: the Content-gap analysis card (a Pro feature) now shows an example preview of what the real results look like instead of a plain sentence.

= 0.9.1 =
* Critical fix: 0.9.0 was committed to the WordPress.org SVN repository without `includes/license/class-abds-seo-pricing.php` (a new file added by that release, missed at commit time) — every site running 0.9.0 hit a fatal error on update. 0.9.1 is 0.9.0 with the missing file included. No other changes.

= 0.9.0 =
* Every "Upgrade plan" link now lands on a real Upgrade screen: what each paid tier gives, its price in both USD and UAH, and a direct link to the abds-seo.com pricing page to buy — instead of the Settings screen with no prices and no way to purchase. Locked-feature teasers also show a starting price now.
* Classic Editor: the meta box added in 0.8.1 could only show a score for a keyword already set elsewhere — it had no way to enter one. Added a focus-keyword field directly in the meta box, so entering a keyword and saving the post is now enough to get a score there, the same as in Gutenberg.
* A fresh activation now redirects to the Dashboard (once) instead of leaving the plugin silent, and the Dashboard's "no scan yet" state is now a real "Run first site audit" button instead of a passive sentence — plus a "N pages need attention out of M scanned" summary once a scan has run. Reuses the existing scanner and attention-list data; no new analysis logic.
* A single dismissible admin notice after activation, pointing at the Dashboard's first-audit button.
* Refreshed the Ukrainian translation to cover every screen added or changed above (Dashboard, Settings, the Classic Editor meta box, the activation notice).
* The free plugin's promise of making no calls to any ABDS service without a license key is now narrower but still true: opening the Settings screen fetches current prices (anonymous, no site data sent, cached, degrades to built-in prices on failure) so the Upgrade screen is accurate. See the FAQ and "External services" below for the exact scope.

= 0.8.1 =
* Fix: sites using the Classic Editor (with or without a third-party page builder) had no ABDS SEO integration at all beyond the admin menu — the score and recommendations only ever rendered in the Gutenberg sidebar. Added a Classic Editor meta box showing the same score and recommendations, and an SEO-score column in the post list that works regardless of editor. No new analysis logic — both reuse the existing scan data.

= 0.8.0 =
* Commercial preparation: license tiers, optional paid integrations, and WordPress.org readiness.
* Confirmed: a free install with no license key makes zero calls to any ABDS service (regression-tested).
* Full feature set from earlier stages: block-level recommendations, snippet preview, AI (BYOK), SERP and content gaps, rank tracking, local SEO, Google Search Console, internal linking, competitive analysis, CRO analytics, monthly reports, and the weekly digest.

= 0.1.0 =
* First MVP release: plugin core, migration module, technical audit, rule-based content analysis, meta-tag editor, settings page.

== Upgrade Notice ==

= 0.15.2 =
Fixes the sitemap on Polylang sites (every language is listed now) and the sitemap staying empty after a site is opened to search engines. Home pages get a meta description from the tagline.

= 0.15.1 =
Fixes automatic meta descriptions that could be printed empty (Ukrainian and other non-Latin text) or contain page builder markup. Adds tags to the blog, shop and category pages.

= 0.12.0 =
New "Site Audit" screen with live progress: run every check on every page at once and watch results fill in. Always finishes, even on pages that fail to load. "SEO Audit" is renamed "Reports" (same data).

= 0.11.0 =
New Search Appearance and Indexing screens. If you ever migrated from Yoast/Rank Math/AIOSEO: migrated noindex/nofollow settings now actually take effect on your site — check the admin notice, it names exactly which pages.

= 0.10.0 =
Reports is now "SEO Audit", Migration is now "Tools", and pricing moved to a new "Plans" screen. Editors and Authors can now open Dashboard/SEO Audit/Monthly report.

= 0.9.3 =
Content score recalibrated to match Yoast/Rank Math within ~10 points (two real bugs fixed, three checks added) — plus a "what the score is made of" breakdown and live animated feedback in both editors.

= 0.9.2 =
Buy links now go straight to checkout with your tier pre-selected — one fewer click. Classic Editor gained SEO title/description fields with the same preview Gutenberg has. New Dashboard getting-started checklist and Settings feature catalog.

= 0.9.1 =
Critical fix: 0.9.0 was missing a file and caused a fatal error on update. Update to 0.9.1 immediately if you are on 0.9.0.

= 0.9.0 =
Upgrade links now show real prices and a Buy link. Classic Editor can set a focus keyword directly. Activation now guides you to your first audit. Note: opening Settings now fetches current prices anonymously (no site data sent) — see the FAQ.

= 0.8.1 =
Fixes a real bug on Classic Editor sites: the plugin now shows SEO score and recommendations there too, not just in the Gutenberg sidebar.

= 0.8.0 =
First public release. Free features work with no key; paid tiers are optional and license-activated.

== Third-Party Libraries ==

* [Action Scheduler](https://actionscheduler.org/) (Composer dependency `woocommerce/action-scheduler`) — licensed GPL-3.0-or-later. Because this plugin is distributed as "GPLv2 or later", combining it with a GPLv3 component is compatible: the combined work is distributed under GPLv3. All other direct dependencies (`@wordpress/*` packages) are GPL-2.0-or-later, matching directly.
