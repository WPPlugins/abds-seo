/**
 * M3a (zvedene-tz-seo-reliz-0-13, 2026-09-21-audyt-diyevi-problemy.md 2.2):
 * the on-page SEO issue overlay. Loaded ONLY when
 * ABDS_SEO_Audit_Frontend_Overlay's own gates (singular, nonce, capability,
 * toggle param) already passed server-side — see that class's own docblock
 * for why this script never reaches an anonymous visitor.
 *
 * Vanilla JS/DOM, not React — this runs on an arbitrary theme's live page,
 * not inside wp-admin, so it stays outside that theme's own CSS cascade
 * and carries no element/components package weight. The i18n package IS
 * pulled in though (unlike abds-seo-pro/src/cro-tracker.js's own fully
 * dependency-free build): that script's minimalism is about
 * ANONYMOUS-visitor load weight, which doesn't apply here — this bundle
 * only ever loads for a gated, logged-in editor, the exact audience
 * src/audit.js already serves while freely using the same package itself.
 * The panel's own text needs the same translatability as every other
 * admin-facing string in the plugin.
 *
 * Config is injected as window.abdsSeoHighlight by the enqueue
 * (ABDS_SEO_Audit_Highlight_Overlay): { restUrl, nonce, postId }.
 *
 * Locator coverage is partial by design (M2 2.3's own scope): only
 * missing_alt (details.srcs, matched against each <img>'s raw src
 * attribute) and multiple_h1 (details.positions, the Nth <h1> in document
 * order) carry a real DOM locator today. Every other issue still appears
 * in the side panel, just without an outline — matching the source TZ's
 * own "що неможливо — лишається в бічній панелі без обведення, це
 * нормально."
 */

import { __, sprintf } from '@wordpress/i18n';

( function () {
	'use strict';

	const cfg = window.abdsSeoHighlight;
	if ( ! cfg || ! cfg.restUrl || ! cfg.postId ) {
		return;
	}

	const SEVERITY_GROUP = {
		critical: 'critical',
		high: 'warning',
		medium: 'warning',
		low: 'info',
		notice: 'info',
	};

	/**
	 * The best guess at "the post_content area" in the rendered page, tried
	 * in this order. Confirmed necessary, not just theoretical: on Twenty
	 * Twenty-Five (a core block theme), the post TITLE renders as its own
	 * `<h1 class="wp-block-post-title">` ahead of the content, which an
	 * unscoped `document.querySelectorAll('h1')` would count as position 0
	 * — shifting every multiple_h1 position server-side positions() counted
	 * against raw post_content (which never includes the title) one slot
	 * off from what an unscoped query finds live. `.entry-content` (present
	 * on that same theme too, for template-compat) correctly excludes it.
	 *
	 * @return {Element|Document} The scoped root, or `document` as a last resort.
	 */
	function contentRoot() {
		const selectors = [
			'.entry-content',
			'.wp-block-post-content',
			'article .content',
			'main article',
			'article',
		];
		for ( const sel of selectors ) {
			const el = document.querySelector( sel );
			if ( el ) {
				return el;
			}
		}
		return document;
	}

	/**
	 * Finds the DOM elements a locatable issue's details point at.
	 * Best-effort even with contentRoot()'s scoping: both locators were
	 * computed against the raw post_content string server-side
	 * (ABDS_SEO_Audit_Check_Technical::locators()), not the fully rendered
	 * page, so a theme whose content wrapper doesn't match any selector
	 * above (falls back to the whole document) can still be off. Not
	 * provably correct for every theme; flagged here rather than silently
	 * assumed.
	 *
	 * @param {Object} issue One issue from GET .../current-page-issues.
	 * @return {Element[]} Matched elements, possibly empty.
	 */
	function locate( issue ) {
		const details = issue.details || {};
		const root = contentRoot();

		if (
			'missing_alt' === issue.issue_key &&
			Array.isArray( details.srcs )
		) {
			const imgs = Array.from( root.querySelectorAll( 'img' ) );
			return details.srcs
				.map( ( src ) =>
					imgs.find( ( img ) => img.getAttribute( 'src' ) === src )
				)
				.filter( Boolean );
		}

		if (
			'multiple_h1' === issue.issue_key &&
			Array.isArray( details.positions )
		) {
			const headings = Array.from( root.querySelectorAll( 'h1' ) );
			return details.positions
				.map( ( pos ) => headings[ pos - 1 ] )
				.filter( Boolean );
		}

		return [];
	}

	/**
	 * Outlines one element and gives it a numbered badge, without touching
	 * layout: `outline` (unlike `border`) never affects the box model, and
	 * the badge is a separately-positioned fixed-layer element, never a
	 * child inserted into the target's own DOM subtree.
	 *
	 * @param {Element} el     Target element.
	 * @param {string}  group  'critical'|'warning'|'info'.
	 * @param {number}  number Badge number shown on the element.
	 * @param {Element} layer  The fixed overlay layer badges are appended to.
	 */
	function mark( el, group, number, layer ) {
		el.style.outline = `3px solid var(--abds-hl-${ group })`;
		el.style.outlineOffset = '2px';

		const badge = document.createElement( 'span' );
		badge.className = `abds-seo-hl-badge abds-seo-hl-badge--${ group }`;
		badge.textContent = String( number );
		layer.appendChild( badge );

		const position = () => {
			const rect = el.getBoundingClientRect();
			badge.style.top = `${ rect.top + window.scrollY - 10 }px`;
			badge.style.left = `${ rect.left + window.scrollX - 10 }px`;
		};
		position();

		return position;
	}

	/**
	 * Builds the fixed side panel listing every issue on this page.
	 *
	 * @param {Array}    issues     All issues from the REST response.
	 * @param {Function} scrollToEl Called with an element to scroll to it (or null if this issue has none).
	 * @return {Element} The panel element (not yet attached).
	 */
	function buildPanel( issues, scrollToEl ) {
		const panel = document.createElement( 'div' );
		panel.className = 'abds-seo-hl-panel';

		const heading = document.createElement( 'h2' );
		heading.className = 'abds-seo-hl-panel__title';
		heading.textContent = sprintf(
			/* translators: %d: number of SEO issues found on this page. */
			__( 'SEO issues (%d)', 'abds-seo' ),
			issues.length
		);
		panel.appendChild( heading );

		const list = document.createElement( 'ul' );
		list.className = 'abds-seo-hl-panel__list';

		issues.forEach( ( issue, index ) => {
			const item = document.createElement( 'li' );
			item.className = 'abds-seo-hl-panel__item';

			const group = SEVERITY_GROUP[ issue.severity ] || 'info';
			const badge = document.createElement( 'span' );
			badge.className = `abds-seo-hl-badge abds-seo-hl-badge--${ group } abds-seo-hl-panel__badge`;
			badge.textContent = String( index + 1 );
			item.appendChild( badge );

			const title = document.createElement( 'strong' );
			title.className = 'abds-seo-hl-panel__item-title';
			title.textContent = issue.title || issue.message;
			item.appendChild( title );

			if ( issue.how_to_fix ) {
				const how = document.createElement( 'p' );
				how.className = 'abds-seo-hl-panel__how';
				how.textContent = issue.how_to_fix;
				item.appendChild( how );
			}

			const actions = document.createElement( 'div' );
			actions.className = 'abds-seo-hl-panel__actions';

			if ( 'post' === issue.fix_location ) {
				const edit = document.createElement( 'a' );
				edit.href = cfg.editUrl || '#';
				edit.target = '_blank';
				edit.rel = 'noopener noreferrer';
				edit.textContent = __( 'Edit', 'abds-seo' );
				actions.appendChild( edit );
			} else if (
				issue.fix_location &&
				issue.fix_location.indexOf( 'settings:' ) === 0 &&
				cfg.settingsUrl
			) {
				const settings = document.createElement( 'a' );
				settings.href =
					cfg.settingsUrl +
					'#' +
					issue.fix_location.slice( 'settings:'.length );
				settings.target = '_blank';
				settings.rel = 'noopener noreferrer';
				settings.textContent = __( 'Go to settings', 'abds-seo' );
				actions.appendChild( settings );
			}

			if ( issue.__element ) {
				const jump = document.createElement( 'button' );
				jump.type = 'button';
				jump.className = 'abds-seo-hl-panel__jump';
				jump.textContent = __( 'Show on page', 'abds-seo' );
				jump.addEventListener( 'click', () =>
					scrollToEl( issue.__element )
				);
				actions.appendChild( jump );
			}

			item.appendChild( actions );
			list.appendChild( item );
		} );

		panel.appendChild( list );
		return panel;
	}

	// cfg.restUrl already carries its own query string on a site with plain
	// (non-pretty) permalinks -- rest_url() there returns
	// "...index.php?rest_route=/...", so a second "?" would corrupt it
	// (the whole rest_route value would swallow "?post_id=..." literally).
	// This is the one thing api-fetch normally handles for admin screens;
	// this script stays dependency-free, so it does the same join by hand.
	const separator = cfg.restUrl.indexOf( '?' ) === -1 ? '?' : '&';

	fetch(
		`${ cfg.restUrl }${ separator }post_id=${ encodeURIComponent(
			cfg.postId
		) }`,
		{ headers: { 'X-WP-Nonce': cfg.nonce } }
	)
		.then( ( r ) => ( r.ok ? r.json() : [] ) )
		.then( ( issues ) => {
			if ( ! Array.isArray( issues ) || 0 === issues.length ) {
				return;
			}

			const layer = document.createElement( 'div' );
			layer.className = 'abds-seo-hl-layer';
			document.body.appendChild( layer );

			const repositioners = [];

			// The on-page badge number must match this SAME issue's number
			// in the side panel (index + 1 in the full list, not a
			// separate counter for locatable issues only) — otherwise
			// on-page "2" and panel "2" would name two different issues
			// whenever an earlier issue in severity order has no locator,
			// which is the common case.
			issues.forEach( ( issue, index ) => {
				const els = locate( issue );
				if ( 0 === els.length ) {
					return;
				}
				const panelNumber = index + 1;
				const group = SEVERITY_GROUP[ issue.severity ] || 'info';
				els.forEach( ( el ) => {
					repositioners.push( mark( el, group, panelNumber, layer ) );
				} );
				// First matched element is what "Show on page" scrolls to.
				issue.__element = els[ 0 ];
			} );

			const reposition = () => repositioners.forEach( ( fn ) => fn() );
			window.addEventListener( 'scroll', reposition, { passive: true } );
			window.addEventListener( 'resize', reposition );

			const scrollToEl = ( el ) => {
				el.scrollIntoView( { behavior: 'smooth', block: 'center' } );
			};

			const panel = buildPanel( issues, scrollToEl );
			document.body.appendChild( panel );

			// Coordinator, 2026-09-23: the panel used to sit as a fixed
			// overlay ON TOP of the page's own right edge, hiding exactly
			// the content/menu it exists to help inspect. Shifting the
			// whole document's own box left by the panel's width means
			// nothing on the page is ever actually covered, instead of
			// requiring a collapse click to see it. Repositioning runs
			// again one frame later, once the browser has reflowed the
			// document at its new (narrower) width -- badges were placed
			// from getBoundingClientRect() readings taken before this
			// shift, which the shift itself does not fire a scroll/resize
			// event for.
			document.documentElement.classList.add( 'abds-seo-hl-shifted' );
			window.requestAnimationFrame( reposition );
		} )
		.catch( () => {} );
} )();
