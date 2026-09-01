/**
 * Pixel-width truncation for the Google SERP snippet preview, matching how
 * Google actually truncates (by rendered width, not character count) rather
 * than the character-limit heuristic used elsewhere in this sidebar.
 *
 * Reference values: 600px (title) / 920px (description), desktop SERP,
 * measured against a 14px Arial baseline — the same approach Yoast SEO and
 * Rank Math use (Google doesn't publish an official number; the industry
 * converged on these after Google's SERP redesign). Sourced from Screaming
 * Frog's technical SEO write-up on pixel-width title/description limits
 * (https://www.screamingfrog.co.uk/blog/page-title-meta-description-lengths-by-pixel-width/),
 * cross-checked against several independent pixel-width checker tools that
 * cite the same 600px/920px/Arial-14px baseline; Yoast's own GitHub source
 * (Yoast/wordpress-seo) is the authoritative reference to re-verify against
 * directly if these drift, but wasn't directly readable at the time this was
 * written (GitHub's code-search API required authentication this session
 * didn't have). These are approximations, not a guaranteed contract — Google
 * changes SERP rendering periodically, so re-check when snippet complaints
 * come in ("my title isn't actually truncating like the preview said").
 *
 * Desktop-only for now; Google's mobile SERP allows more width, so a mobile
 * profile would need its own limits — deferred, not implemented here (open
 * item for a later pass, not blocking this one).
 */

export const SNIPPET_TITLE_MAX_WIDTH_PX = 600;
export const SNIPPET_DESCRIPTION_MAX_WIDTH_PX = 920;
export const SNIPPET_MEASURE_FONT = '400 14px arial';

let measureContext = null;

/**
 * Lazily creates (and caches) the offscreen canvas 2D context used to
 * measure text width. Never attached to the DOM.
 *
 * @return {CanvasRenderingContext2D} Configured measurement context.
 */
function getMeasureContext() {
	if ( ! measureContext ) {
		const canvas = document.createElement( 'canvas' );
		measureContext = canvas.getContext( '2d' );
		measureContext.font = SNIPPET_MEASURE_FONT;
	}

	return measureContext;
}

/**
 * Measures a string's rendered width in pixels at SNIPPET_MEASURE_FONT.
 *
 * @param {string} text Text to measure.
 * @return {number} Width in pixels.
 */
export function measureTextWidth( text ) {
	return getMeasureContext().measureText( text ).width;
}

/**
 * Truncates text to fit within a pixel width, appending an ellipsis when
 * truncation happens (never silently hard-clipping). The measure function
 * is injected — production code passes measureTextWidth() (real canvas
 * measurement); tests pass a deterministic mock, since jsdom's canvas
 * support doesn't implement measureText() without the native `canvas`
 * package, which this project deliberately avoids adding (a heavy
 * native-build dependency for a single test file, on an environment that's
 * already shown itself fragile for native npm builds on Windows).
 *
 * @param {string}                   text       Full text.
 * @param {number}                   maxWidthPx Maximum width in pixels.
 * @param {(text: string) => number} measureFn  Width-measuring function.
 * @return {{text: string, isTruncated: boolean}} Possibly-truncated text and whether truncation occurred.
 */
export function truncateToPixelWidth(
	text,
	maxWidthPx,
	measureFn = measureTextWidth
) {
	if ( '' === text || measureFn( text ) <= maxWidthPx ) {
		return { text, isTruncated: false };
	}

	const ellipsis = '…';
	let end = text.length;

	while (
		end > 0 &&
		measureFn( text.slice( 0, end ) + ellipsis ) > maxWidthPx
	) {
		end -= 1;
	}

	return { text: text.slice( 0, end ) + ellipsis, isTruncated: true };
}
