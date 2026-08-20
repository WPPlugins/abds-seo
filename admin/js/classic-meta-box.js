/**
 * Classic Editor meta box: live char-count gauges + pixel-accurate Google
 * snippet preview.
 *
 * No build step — plain vanilla JS. Deliberately ports the exact same
 * truncation algorithm and constants (600px/920px title/description width,
 * 14px Arial, canvas measureText) as src/snippet-width.js, and the same
 * 60/160 char-count thresholds as src/sidebar.js's CharCount component, so
 * the Classic Editor and Gutenberg surfaces agree pixel-for-pixel and
 * character-for-character rather than drifting into two slightly different
 * previews.
 *
 * @package ABDS_SEO
 */
( function () {
	'use strict';

	var SNIPPET_TITLE_MAX_WIDTH_PX = 600;
	var SNIPPET_DESCRIPTION_MAX_WIDTH_PX = 920;
	var SNIPPET_MEASURE_FONT = '400 14px arial';

	var L10N = window.abdsSeoClassicMeta || {
		noTitle: '(No title)',
		noDescription: '(No description)',
	};

	var measureCtx = null;

	/**
	 * Lazily creates and caches an offscreen canvas 2D context for text
	 * measurement — never attached to the DOM.
	 *
	 * @return {CanvasRenderingContext2D} The measuring context.
	 */
	function getMeasureContext() {
		if ( measureCtx ) {
			return measureCtx;
		}
		var canvas = document.createElement( 'canvas' );
		measureCtx = canvas.getContext( '2d' );
		measureCtx.font = SNIPPET_MEASURE_FONT;
		return measureCtx;
	}

	/**
	 * @param {string} text Text to measure.
	 * @return {number} Pixel width at 14px Arial.
	 */
	function measureTextWidth( text ) {
		return getMeasureContext().measureText( text ).width;
	}

	/**
	 * Truncates text to fit a pixel width, appending a single ellipsis
	 * character when truncated. Mirrors src/snippet-width.js exactly.
	 *
	 * @param {string} text      Text to truncate.
	 * @param {number} maxWidthPx Max width in pixels.
	 * @return {string} The (possibly truncated) text.
	 */
	function truncateToPixelWidth( text, maxWidthPx ) {
		if ( '' === text || measureTextWidth( text ) <= maxWidthPx ) {
			return text;
		}

		var end = text.length;
		while ( end > 0 && measureTextWidth( text.slice( 0, end ) + '…' ) > maxWidthPx ) {
			end--;
		}

		return text.slice( 0, end ) + '…';
	}

	/**
	 * Updates one field's "N / max" gauge and its is-over state.
	 *
	 * @param {HTMLElement} field   The input/textarea.
	 * @param {HTMLElement} countEl The gauge element.
	 */
	function updateCount( field, countEl ) {
		var max = parseInt( countEl.getAttribute( 'data-max' ), 10 ) || 0;
		var length = ( field.value || '' ).length;
		countEl.textContent = length + ' / ' + max;
		countEl.classList.toggle( 'is-over', length > max );
	}

	/**
	 * Re-renders the snippet preview from the current field values.
	 *
	 * @param {HTMLElement} root The meta box's snippet wrapper.
	 */
	function updatePreview( root ) {
		var titleField = root.querySelector( '[data-abds-seo-field="title"]' );
		var descField = root.querySelector( '[data-abds-seo-field="description"]' );
		var previewTitle = root.querySelector( '[data-abds-seo-preview-title]' );
		var previewDescription = root.querySelector( '[data-abds-seo-preview-description]' );

		if ( ! titleField || ! descField || ! previewTitle || ! previewDescription ) {
			return;
		}

		var title = titleField.value || '';
		var description = descField.value || '';

		previewTitle.textContent = title
			? truncateToPixelWidth( title, SNIPPET_TITLE_MAX_WIDTH_PX )
			: L10N.noTitle;
		previewDescription.textContent = description
			? truncateToPixelWidth( description, SNIPPET_DESCRIPTION_MAX_WIDTH_PX )
			: L10N.noDescription;
	}

	document.addEventListener( 'DOMContentLoaded', function () {
		var root = document.querySelector( '[data-abds-seo-snippet]' );
		if ( ! root ) {
			return;
		}

		var fields = root.querySelectorAll( '[data-abds-seo-field]' );
		fields.forEach( function ( field ) {
			var wrapper = field.closest( '.abds-seo-classic-field' );
			var countEl = wrapper ? wrapper.querySelector( '[data-abds-seo-count]' ) : null;

			if ( countEl ) {
				updateCount( field, countEl );
			}

			field.addEventListener( 'input', function () {
				if ( countEl ) {
					updateCount( field, countEl );
				}
				updatePreview( root );
			} );
		} );

		updatePreview( root );
	} );
} )();
