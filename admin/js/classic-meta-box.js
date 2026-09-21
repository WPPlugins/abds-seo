/**
 * Classic Editor meta box: live char-count gauges + gauge fills, pixel-
 * accurate Google snippet preview, and a debounced live SEO score/
 * recommendations recalculation.
 *
 * No build step — plain vanilla JS. Deliberately ports the exact same
 * truncation algorithm and constants (600px/920px title/description width,
 * 14px Arial, canvas measureText) as src/snippet-width.js, the same 60/160
 * char-count thresholds and score bands as src/sidebar.js, and the same
 * live-preview REST contract (POST /content-analysis-preview) the Gutenberg
 * sidebar uses, so the Classic Editor and Gutenberg surfaces agree
 * pixel-for-pixel, character-for-character, and score-for-score rather than
 * drifting into two slightly different implementations.
 *
 * Live recalculation is scoped to the meta box's OWN fields (title,
 * description, focus keyword) only — it does not listen to the main content
 * editor, which Classic Editor exposes as a raw textarea/TinyMCE instance
 * this meta box has no reason to hook into. Re-scoring against edited body
 * content still happens on save (the existing analyze() call on page
 * reload).
 *
 * @package
 */
( function () {
	'use strict';

	const SNIPPET_TITLE_MAX_WIDTH_PX = 600;
	const SNIPPET_DESCRIPTION_MAX_WIDTH_PX = 920;
	const SNIPPET_MEASURE_FONT = '400 14px arial';
	const LIVE_DEBOUNCE_MS = 1400;
	const RESOLVED_LINGER_MS = 2500;
	const RING_RADIUS = 26;
	const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
	const RING_ANIMATION_MS = 600;
	// 1.5: the toggle event fires on every open AND close, so a fast
	// double-toggle (or a user idly clicking it) must not queue one
	// request per event -- only the LAST state within this window is
	// ever sent.
	const PREFERENCE_SAVE_DEBOUNCE_MS = 800;

	const L10N = window.abdsSeoClassicMeta || {
		noTitle: '(No title)',
		noDescription: '(No description)',
		noIssues: 'No issues found for this focus keyword.',
		scoreLabel: 'SEO score',
		breakdownLabel: 'What the score is made of',
		breakdownLabelTemplate: 'What the score is made of (%1$d of %2$d points)',
		fixCounterTemplate: 'Fixed %1$d of %2$d',
		previewUrl: '',
		restNonce: '',
		breakdownOpen: true,
		uiPreferencesUrl: '',
	};

	let measureCtx = null;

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
		const canvas = document.createElement( 'canvas' );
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
	 * @param {string} text       Text to truncate.
	 * @param {number} maxWidthPx Max width in pixels.
	 * @return {string} The (possibly truncated) text.
	 */
	function truncateToPixelWidth( text, maxWidthPx ) {
		if ( '' === text || measureTextWidth( text ) <= maxWidthPx ) {
			return text;
		}

		let end = text.length;
		while (
			end > 0 &&
			measureTextWidth( text.slice( 0, end ) + '…' ) > maxWidthPx
		) {
			end--;
		}

		return text.slice( 0, end ) + '…';
	}

	/**
	 * Bands a 0-100 score the same way
	 * ABDS_SEO_Content_Analyzer::categorize_score() does on the PHP side.
	 *
	 * @param {number} score 0-100 content score.
	 * @return {string} 'good' | 'ok' | 'poor'.
	 */
	function scoreBand( score ) {
		if ( score >= 80 ) {
			return 'good';
		}
		if ( score >= 60 ) {
			return 'ok';
		}
		return 'poor';
	}

	/**
	 * Updates one field's "N / max" gauge text, is-over state, and fill bar.
	 *
	 * @param {HTMLElement} field   The input/textarea.
	 * @param {HTMLElement} countEl The gauge element.
	 */
	function updateCount( field, countEl ) {
		const max = parseInt( countEl.getAttribute( 'data-max' ), 10 ) || 0;
		const length = ( field.value || '' ).length;
		const ratio = max > 0 ? length / max : 0;
		const over = length > max;
		let state = 'good';
		if ( over ) {
			state = 'poor';
		} else if ( ratio >= 0.8 ) {
			state = 'ok';
		}

		countEl.textContent = length + ' / ' + max;
		countEl.classList.toggle( 'is-over', over );

		const wrap = countEl.closest( '.abds-seo-char-count-wrap' );
		const fillEl = wrap
			? wrap.querySelector( '[data-abds-seo-gauge-fill]' )
			: null;
		if ( fillEl ) {
			fillEl.style.setProperty(
				'--abds-seo-char-gauge-ratio',
				Math.min( 1, ratio )
			);
			fillEl.className =
				'abds-seo-char-gauge__fill abds-seo-char-gauge__fill--' + state;
		}
	}

	/**
	 * Re-renders the snippet preview from the current field values.
	 *
	 * @param {HTMLElement} root The meta box's snippet wrapper.
	 */
	function updatePreview( root ) {
		const titleField = root.querySelector(
			'[data-abds-seo-field="title"]'
		);
		const descField = root.querySelector(
			'[data-abds-seo-field="description"]'
		);
		const previewTitle = root.querySelector(
			'[data-abds-seo-preview-title]'
		);
		const previewDescription = root.querySelector(
			'[data-abds-seo-preview-description]'
		);

		if (
			! titleField ||
			! descField ||
			! previewTitle ||
			! previewDescription
		) {
			return;
		}

		const title = titleField.value || '';
		const description = descField.value || '';

		previewTitle.textContent = title
			? truncateToPixelWidth( title, SNIPPET_TITLE_MAX_WIDTH_PX )
			: L10N.noTitle;
		previewDescription.textContent = description
			? truncateToPixelWidth(
					description,
					SNIPPET_DESCRIPTION_MAX_WIDTH_PX
			  )
			: L10N.noDescription;
	}

	/**
	 * Builds the score-ring + recommendations-list markup the first time a
	 * live result arrives for a post that started with no focus keyword set
	 * (PHP only server-renders that markup when a keyword already exists at
	 * page-load — see render_classic_meta_box()). Mirrors
	 * ABDS_SEO_Score_Visibility::render_live_result_markup()'s structure so
	 * animateScoreRing()/renderRecommendations() can update it exactly like
	 * they update the server-rendered version. No-ops once the skeleton
	 * already exists (checked via the score-ring element).
	 *
	 * @param {HTMLElement} liveRoot The live-result container.
	 */
	function ensureLiveResultSkeleton( liveRoot ) {
		if ( liveRoot.querySelector( '[data-abds-seo-score-ring]' ) ) {
			return;
		}

		const gradientId =
			'abds-seo-ring-grad-' + Math.random().toString( 36 ).slice( 2 );

		liveRoot.innerHTML =
			'<div class="abds-seo-score-row" data-abds-seo-score-row>' +
			'<span class="abds-seo-score-ring abds-seo-score-ring--poor" data-abds-seo-score-ring data-score="0" data-band="">' +
			'<canvas class="abds-seo-score-ring__confetti" data-abds-seo-confetti width="64" height="64" aria-hidden="true"></canvas>' +
			'<svg class="abds-seo-score-ring__svg" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">' +
			'<defs><linearGradient id="' +
			gradientId +
			'" x1="0%" y1="0%" x2="100%" y2="100%">' +
			'<stop offset="0%" stop-color="#b32d2e"></stop>' +
			'<stop offset="50%" stop-color="#e0b83e"></stop>' +
			'<stop offset="100%" stop-color="#007017"></stop>' +
			'</linearGradient></defs>' +
			'<circle class="abds-seo-score-ring__track" cx="32" cy="32" r="26"></circle>' +
			'<circle class="abds-seo-score-ring__fill" cx="32" cy="32" r="26" stroke="url(#' +
			gradientId +
			')" data-abds-seo-score-ring-fill></circle>' +
			'</svg>' +
			'<span class="abds-seo-score-ring__value" data-abds-seo-score-ring-value>0</span>' +
			'</span>' +
			'<span class="abds-seo-score-row__text">' +
			'<strong>' +
			L10N.scoreLabel +
			'</strong>' +
			'<span class="abds-seo-fix-counter" data-abds-seo-fix-counter></span>' +
			'</span>' +
			'</div>' +
			'<details class="abds-seo-score-breakdown" data-abds-seo-score-breakdown' +
			( L10N.breakdownOpen ? ' open' : '' ) +
			'>' +
			'<summary class="abds-seo-score-breakdown__summary">' +
			L10N.breakdownLabel +
			'</summary>' +
			'<ul class="abds-seo-score-breakdown__list" data-abds-seo-score-breakdown-list></ul>' +
			'</details>' +
			'<ul class="abds-seo-classic-recommendations" data-abds-seo-recommendations></ul>';
	}

	/**
	 * Replaces the live-result container's content with the "couldn't
	 * analyze this page" notice — the JS-side counterpart of
	 * ABDS_SEO_Score_Visibility::render_live_result_markup()'s own null
	 * branch, using the exact same L10N.unavailableMessage string so PHP's
	 * initial render and this live update never show different wording.
	 * Emptying liveRoot means ensureLiveResultSkeleton() correctly rebuilds
	 * the normal ring/breakdown structure from scratch the next time a
	 * fetch DOES come back with a real score — its own no-op guard only
	 * skips rebuilding when a ring element is already present.
	 *
	 * @param {HTMLElement} liveRoot The live-result container.
	 */
	function renderUnavailableNotice( liveRoot ) {
		const notice = document.createElement( 'div' );
		notice.className = 'notice notice-warning inline';
		notice.setAttribute( 'data-abds-seo-unavailable-notice', '' );

		const message = document.createElement( 'p' );
		message.textContent = L10N.unavailableMessage || '';
		notice.appendChild( message );

		liveRoot.innerHTML = '';
		liveRoot.appendChild( notice );
	}

	/**
	 * One-time, explicit-achievement-only confetti burst — the Classic
	 * Editor counterpart of sidebar.js's useAchievementConfetti(). Same
	 * rationale: fires only on the actual transition into the 'good' band,
	 * once per post per browser (localStorage dedup), never on a routine
	 * render of an already-green score.
	 *
	 * @param {HTMLCanvasElement} canvas Canvas to draw the burst into.
	 */
	function burstConfetti( canvas ) {
		if ( ! canvas ) {
			return;
		}
		const ctx = canvas.getContext( '2d' );
		const size = canvas.width;
		const colors = [ '#ffd500', '#005bbb', '#007017' ];
		const center = size / 2;
		const particles = [];
		for ( let i = 0; i < 22; i++ ) {
			particles.push( {
				x: center,
				y: center,
				vx: ( Math.random() - 0.5 ) * 6,
				vy: ( Math.random() - 1.3 ) * 6,
				size: 3 + Math.random() * 3,
				color: colors[ i % colors.length ],
				life: 1,
			} );
		}

		const frame = function () {
			ctx.clearRect( 0, 0, size, size );
			let alive = false;
			particles.forEach( function ( p ) {
				p.x += p.vx;
				p.y += p.vy;
				p.vy += 0.18;
				p.life -= 0.018;
				if ( p.life > 0 ) {
					alive = true;
					ctx.globalAlpha = Math.max( p.life, 0 );
					ctx.fillStyle = p.color;
					ctx.fillRect( p.x, p.y, p.size, p.size );
				}
			} );
			ctx.globalAlpha = 1;
			if ( alive ) {
				window.requestAnimationFrame( frame );
			}
		};
		window.requestAnimationFrame( frame );
	}

	/**
	 * Fires burstConfetti() the first time (per post, per browser) the ring
	 * transitions into the 'good' band — not on every render where the band
	 * already is 'good'. Mirrors sidebar.js's useCelebrateEnteringGreen().
	 *
	 * @param {HTMLElement} ring         The score-ring element (carries data-band).
	 * @param {string}      band         New band ('good'|'ok'|'poor').
	 * @param {?number}     postId       Current post ID (dedup key scope).
	 * @param {boolean}     reduceMotion Whether prefers-reduced-motion is active.
	 */
	function maybeCelebrateEnteringGreen( ring, band, postId, reduceMotion ) {
		const previousBand = ring.getAttribute( 'data-band' ) || '';
		ring.setAttribute( 'data-band', band );

		if ( reduceMotion || 'good' !== band || 'good' === previousBand ) {
			return;
		}
		if ( ! postId ) {
			return;
		}

		const storageKey = 'abds_seo_celebrated_green_' + postId;
		try {
			if ( window.localStorage.getItem( storageKey ) ) {
				return;
			}
			window.localStorage.setItem( storageKey, '1' );
		} catch ( e ) {
			// Storage unavailable — celebrate anyway; see sidebar.js's
			// useCelebrateEnteringGreen() docblock for the same call.
		}

		burstConfetti( ring.querySelector( '[data-abds-seo-confetti]' ) );
	}

	/**
	 * Updates the "what the score is made of" disclosure from a live fetch
	 * response — mirrors render_score_breakdown_markup() in
	 * class-abds-seo-score-visibility.php so both the initial server render
	 * and every subsequent live update use the exact same icon/state rules.
	 *
	 * points/max (P3, 2026-09-05) are content_score_points/content_score_max
	 * from the API response — the RAW earned/possible totals these rows sum
	 * to, deliberately shown in the summary rather than the normalized
	 * content_score the ring shows (the two no longer match when a check is
	 * excluded) — see render_score_breakdown_markup()'s own docblock.
	 *
	 * @param {HTMLElement} liveRoot  The live-result container.
	 * @param {Object[]}    breakdown score_breakdown rows from the API response.
	 * @param {?number}     points    content_score_points, or null/undefined to
	 *                                fall back to the plain (non-templated) label.
	 * @param {?number}     max       content_score_max.
	 */
	function renderScoreBreakdown( liveRoot, breakdown, points, max ) {
		const list = liveRoot.querySelector(
			'[data-abds-seo-score-breakdown-list]'
		);
		if ( ! list || ! breakdown ) {
			return;
		}

		const summary = liveRoot.querySelector(
			'[data-abds-seo-score-breakdown] > summary'
		);
		if ( summary ) {
			summary.textContent =
				'number' === typeof points && 'number' === typeof max
					? L10N.breakdownLabelTemplate
							.replace( '%1$d', String( points ) )
							.replace( '%2$d', String( max ) )
					: L10N.breakdownLabel;
		}

		list.innerHTML = '';

		breakdown.forEach( function ( item ) {
			let state = 'empty';
			let icon = '✕';
			if ( item.points >= item.max_points ) {
				state = 'full';
				icon = '✓';
			} else if ( item.points > 0 ) {
				state = 'partial';
				icon = '±';
			}

			const listItem = document.createElement( 'li' );
			listItem.className =
				'abds-seo-score-breakdown__item abds-seo-score-breakdown__item--' +
				state;

			const iconEl = document.createElement( 'span' );
			iconEl.className = 'abds-seo-score-breakdown__icon';
			iconEl.setAttribute( 'aria-hidden', 'true' );
			iconEl.textContent = icon;

			const labelEl = document.createElement( 'span' );
			labelEl.className = 'abds-seo-score-breakdown__label';
			labelEl.textContent = item.label;

			const pointsEl = document.createElement( 'span' );
			pointsEl.className = 'abds-seo-score-breakdown__points';
			pointsEl.textContent = item.points + '/' + item.max_points;

			listItem.appendChild( iconEl );
			listItem.appendChild( labelEl );
			listItem.appendChild( pointsEl );
			list.appendChild( listItem );
		} );
	}

	/**
	 * Animates the score ring + number from whatever it currently shows to
	 * a new score, via requestAnimationFrame (eased) for the number and the
	 * ring's stroke-dashoffset. The ring's stroke is a fixed poor→ok→good
	 * gradient set once in ensureLiveResultSkeleton() (the "living dial"
	 * from the owner-approved wow-layer mockup), not a per-band colour swap
	 * — the `abds-seo-score-ring--{band}` class still applies (used
	 * elsewhere, e.g. potential future styling), it just no longer drives
	 * the stroke colour itself. Triggers the one-time achievement-confetti
	 * burst on entering the 'good' band. Skips all animation, including
	 * confetti, under prefers-reduced-motion.
	 *
	 * @param {HTMLElement} liveRoot The [data-abds-seo-live-result] container.
	 * @param {number}      score    New score — ALWAYS 0-100 (P3, 2026-09-05):
	 *                               ABDS_SEO_Content_Analyzer normalizes at the
	 *                               point the score is born, specifically so
	 *                               this ring (and every other consumer) never
	 *                               has to know that a post lacking images/
	 *                               links scores against a smaller raw
	 *                               denominator internally. See
	 *                               renderScoreBreakdown() for the raw "N of M
	 *                               points" figure that DOES vary.
	 * @param {?number}     postId   Current post ID (confetti dedup scope).
	 */
	function animateScoreRing( liveRoot, score, postId ) {
		const ring = liveRoot.querySelector( '[data-abds-seo-score-ring]' );
		const fillCircle = liveRoot.querySelector(
			'[data-abds-seo-score-ring-fill]'
		);
		const valueEl = liveRoot.querySelector(
			'[data-abds-seo-score-ring-value]'
		);
		if ( ! ring || ! fillCircle || ! valueEl ) {
			return;
		}

		let from = parseInt( ring.getAttribute( 'data-score' ), 10 );
		if ( isNaN( from ) ) {
			from = score;
		}
		ring.setAttribute( 'data-score', String( score ) );

		const reduceMotion = window.matchMedia(
			'(prefers-reduced-motion: reduce)'
		).matches;

		const applyFrame = function ( displayScore ) {
			const offset =
				RING_CIRCUMFERENCE *
				( 1 - Math.max( 0, Math.min( 100, displayScore ) ) / 100 );
			fillCircle.style.strokeDasharray =
				RING_CIRCUMFERENCE + ' ' + RING_CIRCUMFERENCE;
			fillCircle.style.strokeDashoffset = String( offset );
			valueEl.textContent = String( Math.round( displayScore ) );
			ring.className =
				'abds-seo-score-ring abds-seo-score-ring--' +
				scoreBand( displayScore );
		};

		const finish = function ( finalScore ) {
			maybeCelebrateEnteringGreen(
				ring,
				scoreBand( finalScore ),
				postId,
				reduceMotion
			);
		};

		if ( reduceMotion || from === score ) {
			applyFrame( score );
			finish( score );
			return;
		}

		let start = null;
		const tick = function ( now ) {
			if ( null === start ) {
				start = now;
			}
			const t = Math.min( 1, ( now - start ) / RING_ANIMATION_MS );
			const eased = 1 - Math.pow( 1 - t, 3 );
			applyFrame( from + ( score - from ) * eased );

			if ( t < 1 ) {
				window.requestAnimationFrame( tick );
			} else {
				finish( score );
			}
		};
		window.requestAnimationFrame( tick );
	}

	/**
	 * Diffs the previous vs. new recommendation list (by target) and
	 * returns the previous recommendation objects that are no longer
	 * present — i.e. just fixed. Mirrors sidebar.js's
	 * useResolvedTransitions() diff logic; returning the full objects (not
	 * just target strings) keeps each resolved item's original message
	 * available to render in its "done" state.
	 *
	 * @param {Object[]} previousRecommendations Recommendations shown before.
	 * @param {Object[]} nextRecommendations     Recommendations in the new result.
	 * @return {Object[]} Recommendation objects that just resolved.
	 */
	function diffResolvedRecommendations(
		previousRecommendations,
		nextRecommendations
	) {
		const nextTargets = {};
		nextRecommendations.forEach( function ( rec ) {
			nextTargets[ rec.target ] = true;
		} );
		return previousRecommendations.filter( function ( rec ) {
			return ! nextTargets[ rec.target ];
		} );
	}

	/**
	 * Renders the recommendations list, keeping just-resolved items visible
	 * in a green "done" state for RESOLVED_LINGER_MS instead of letting them
	 * vanish the instant they clear — same rationale as sidebar.js's
	 * useResolvedTransitions(): the cause-and-effect ("I fixed it → it
	 * turned green") needs to actually be visible, not just implied.
	 *
	 * @param {HTMLElement} liveRoot          The live-result container.
	 * @param {Object[]}    recommendations   New recommendation objects.
	 * @param {string[]}    resolvedLingering Targets currently mid-linger.
	 */
	function renderRecommendations(
		liveRoot,
		recommendations,
		resolvedLingering
	) {
		const list = liveRoot.querySelector(
			'[data-abds-seo-recommendations]'
		);
		if ( ! list ) {
			return;
		}

		list.innerHTML = '';

		if ( 0 === recommendations.length && 0 === resolvedLingering.length ) {
			const emptyItem = document.createElement( 'li' );
			emptyItem.setAttribute( 'data-abds-seo-no-issues', '' );
			emptyItem.textContent = L10N.noIssues;
			list.appendChild( emptyItem );
			return;
		}

		recommendations.forEach( function ( rec ) {
			const item = document.createElement( 'li' );
			item.setAttribute( 'data-abds-seo-rec-target', rec.target );
			item.textContent = rec.message;
			list.appendChild( item );
		} );

		resolvedLingering.forEach( function ( entry ) {
			const item = document.createElement( 'li' );
			item.setAttribute( 'data-abds-seo-rec-target', entry.target );
			item.className = 'abds-seo-recommendation--resolved';

			const tick = document.createElement( 'span' );
			tick.className = 'abds-seo-recommendation--resolved__tick';
			tick.textContent = '✓';
			item.appendChild( tick );
			item.appendChild( document.createTextNode( ' ' + entry.message ) );

			list.appendChild( item );
		} );
	}

	/**
	 * Updates the "Fixed N of M" micro-reward counter — the Classic Editor
	 * counterpart of sidebar.js's useResolvedTransitions() fixedCount/
	 * totalCount. `everSeenTargets` is the running set of every recommendation
	 * target seen so far this session; `fixedCount` is everSeenTargets minus
	 * what's still open.
	 *
	 * @param {HTMLElement} liveRoot            The live-result container.
	 * @param {Set<string>} everSeenTargets     Running set of every target seen so far.
	 * @param {Object[]}    openRecommendations Currently-open recommendations.
	 */
	function renderFixCounter(
		liveRoot,
		everSeenTargets,
		openRecommendations
	) {
		const counterEl = liveRoot.querySelector(
			'[data-abds-seo-fix-counter]'
		);
		if ( ! counterEl || 0 === everSeenTargets.size ) {
			return;
		}

		const openTargets = {};
		openRecommendations.forEach( function ( rec ) {
			openTargets[ rec.target ] = true;
		} );
		const fixedCount = Array.from( everSeenTargets ).filter(
			function ( target ) {
				return ! openTargets[ target ];
			}
		).length;

		counterEl.textContent = L10N.fixCounterTemplate
			.replace( '%1$d', String( fixedCount ) )
			.replace( '%2$d', String( everSeenTargets.size ) );
	}

	/**
	 * Wires up the debounced live-recalculation for one meta box instance:
	 * on every input in title/description/focus-keyword, waits
	 * LIVE_DEBOUNCE_MS after the last keystroke, then POSTs the edited
	 * (unsaved) values to /content-analysis-preview and updates the score
	 * ring + recommendations list in place.
	 *
	 * @param {HTMLElement} metaBox The meta box's outer DOM node.
	 */
	function setupLiveRecalculation( metaBox ) {
		const liveRoot = metaBox.querySelector( '[data-abds-seo-live-result]' );
		const keywordField = metaBox.querySelector(
			'[data-abds-seo-field="keyword"]'
		);

		if ( ! liveRoot || ! keywordField || ! L10N.previewUrl ) {
			return;
		}

		const titleField = metaBox.querySelector(
			'[data-abds-seo-field="title"]'
		);
		const descField = metaBox.querySelector(
			'[data-abds-seo-field="description"]'
		);

		const postId = parseInt(
			liveRoot.getAttribute( 'data-abds-seo-post-id' ),
			10
		);
		let debounceTimer = null;
		let activeController = null;
		let resolvedEntries = [];

		// Seed the diff baseline from what the server already rendered, so
		// the first live fetch's "just resolved" detection compares against
		// the real starting state rather than an empty list.
		let previousRecommendations = Array.prototype.map.call(
			liveRoot.querySelectorAll( '[data-abds-seo-rec-target]' ),
			function ( item ) {
				return {
					target: item.getAttribute( 'data-abds-seo-rec-target' ),
					message: item.textContent,
				};
			}
		);
		const everSeenTargets = new Set(
			previousRecommendations.map( function ( rec ) {
				return rec.target;
			} )
		);

		const ringEl = liveRoot.querySelector( '[data-abds-seo-score-ring]' );
		if ( ringEl ) {
			const initialScore = parseInt(
				ringEl.getAttribute( 'data-score' ),
				10
			);
			if ( ! isNaN( initialScore ) ) {
				animateScoreRing( liveRoot, initialScore, postId );
			}
		}
		renderFixCounter( liveRoot, everSeenTargets, previousRecommendations );

		const runFetch = function () {
			const keyword = keywordField.value || '';
			if ( '' === keyword.trim() ) {
				return;
			}

			if ( activeController ) {
				activeController.abort();
			}
			activeController = new AbortController();

			liveRoot.classList.add( 'is-updating' );

			fetch( L10N.previewUrl, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'X-WP-Nonce': L10N.restNonce,
				},
				credentials: 'same-origin',
				signal: activeController.signal,
				body: JSON.stringify( {
					post_id: postId,
					keyword,
					title: titleField ? titleField.value : '',
					description: descField ? descField.value : '',
				} ),
			} )
				.then( function ( response ) {
					return response.ok ? response.json() : null;
				} )
				.then( function ( result ) {
					if ( ! result ) {
						return;
					}

					// P3 (2026-09-04): content_score === null means the
					// analysis genuinely couldn't read the page's content —
					// show the "couldn't analyze" notice instead of a ring
					// silently showing "0" and an empty, falsely-reassuring
					// recommendations list.
					if ( null === result.content_score ) {
						renderUnavailableNotice( liveRoot );
						return;
					}

					ensureLiveResultSkeleton( liveRoot );

					const nextRecommendations = result.recommendations || [];
					const newlyResolved = diffResolvedRecommendations(
						previousRecommendations,
						nextRecommendations
					);
					previousRecommendations = nextRecommendations;
					nextRecommendations.forEach( function ( rec ) {
						everSeenTargets.add( rec.target );
					} );

					resolvedEntries = resolvedEntries.concat( newlyResolved );

					renderRecommendations(
						liveRoot,
						nextRecommendations,
						resolvedEntries
					);
					renderFixCounter(
						liveRoot,
						everSeenTargets,
						nextRecommendations
					);
					animateScoreRing( liveRoot, result.content_score, postId );
					renderScoreBreakdown(
						liveRoot,
						result.score_breakdown,
						result.content_score_points,
						result.content_score_max
					);

					newlyResolved.forEach( function ( entry ) {
						window.setTimeout( function () {
							const index = resolvedEntries.indexOf( entry );
							if ( index !== -1 ) {
								resolvedEntries.splice( index, 1 );
							}
							renderRecommendations(
								liveRoot,
								previousRecommendations,
								resolvedEntries
							);
						}, RESOLVED_LINGER_MS );
					} );
				} )
				.catch( function () {} )
				.finally( function () {
					liveRoot.classList.remove( 'is-updating' );
				} );
		};

		const scheduleFetch = function () {
			if ( debounceTimer ) {
				window.clearTimeout( debounceTimer );
			}
			debounceTimer = window.setTimeout( runFetch, LIVE_DEBOUNCE_MS );
		};

		[ titleField, descField, keywordField ].forEach( function ( field ) {
			if ( field ) {
				field.addEventListener( 'input', scheduleFetch );
			}
		} );
	}

	/**
	 * Saves one named UI preference through the shared store (1.5) —
	 * debounced per key, so rapid toggling of the same control (the
	 * 'toggle' event fires on every open AND close) queues at most one
	 * request, carrying only the LATEST value once things settle, not one
	 * request per event. A failed save is neither thrown (this is a UI
	 * preference, not something worth breaking the page over) nor
	 * silently swallowed (console.warn leaves a real trace instead of a
	 * rejected promise nobody ever sees).
	 *
	 * @param {string}  key   Preference name (must be a name ABDS_SEO_UI_Preferences::DEFAULTS knows).
	 * @param {*}       value New value.
	 */
	const saveUiPreference = ( function () {
		const timers = {};

		return function ( key, value ) {
			if ( ! L10N.uiPreferencesUrl ) {
				return;
			}

			if ( timers[ key ] ) {
				window.clearTimeout( timers[ key ] );
			}

			timers[ key ] = window.setTimeout( function () {
				delete timers[ key ];

				fetch( L10N.uiPreferencesUrl, {
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						'X-WP-Nonce': L10N.restNonce,
					},
					credentials: 'same-origin',
					body: JSON.stringify( { key: key, value: value } ),
				} )
					.then( function ( response ) {
						if ( ! response.ok ) {
							// eslint-disable-next-line no-console
							console.warn(
								'ABDS SEO: could not save the "' +
									key +
									'" preference (HTTP ' +
									response.status +
									').'
							);
						}
					} )
					.catch( function ( error ) {
						// eslint-disable-next-line no-console
						console.warn(
							'ABDS SEO: could not save the "' + key + '" preference.',
							error
						);
					} );
			}, PREFERENCE_SAVE_DEBOUNCE_MS );
		};
	} )();

	/**
	 * Persists the user's own open/closed choice for the score-breakdown
	 * disclosure (SEO-TZ 1.2/1.5) — the native <details> element already
	 * reflects the new state instantly on its own; this only needs to
	 * survive a reload. Listens once on the container (event delegation)
	 * rather than per-element, since ensureLiveResultSkeleton() can
	 * (re)build the <details> node after the page first loads.
	 *
	 * @param {ParentNode} root Search root (document, matching setupLiveRecalculation()).
	 */
	function setupBreakdownTogglePersistence( root ) {
		if ( ! L10N.uiPreferencesUrl ) {
			return;
		}

		root.addEventListener(
			'toggle',
			function ( event ) {
				const details = event.target;
				if (
					! details ||
					! details.matches ||
					! details.matches( '[data-abds-seo-score-breakdown]' )
				) {
					return;
				}

				saveUiPreference( 'score_breakdown_open', details.open );
			},
			true // Capture: 'toggle' does not bubble.
		);
	}

	/**
	 * Priority 4.2 (2026-09-07): Classic Editor counterpart of sidebar.js's
	 * ChangesLog panel. Mirrors CHANGE_TYPE_META_KEY there, but maps to
	 * this file's own [data-abds-seo-field] attribute values (see
	 * CHANGE_TYPE_FIELD below), not a meta key -- rollback here writes a
	 * visible DOM field, not post meta directly (the server already wrote
	 * post meta before this response came back; see undo_change() /
	 * render_classic_history_markup()'s own docblock).
	 *
	 * Rendered with plain DOM calls (formatHistoryDate/renderChangesLogEntry/
	 * setupChangesLog below), not as a React component, and NOT because this
	 * file "already is" vanilla JS elsewhere -- that consistency argument
	 * proves nothing on its own. The actual reason: this classic-editor
	 * screen loads zero React today (this whole file has none). A React root
	 * just for this one small list would mean pulling React onto every
	 * classic-editor page load, for every site, whether or not Pro's own
	 * React-based panels (abds-seo-pro/src/classic-panels.js, gated on Pro
	 * being active) are even present on that screen.
	 *
	 * @param {string} mysqlDatetime A 'Y-m-d H:i:s' string.
	 * @return {string} A locale-formatted date, or the input unchanged.
	 */
	function formatHistoryDate( mysqlDatetime ) {
		const date = new Date( String( mysqlDatetime ).replace( ' ', 'T' ) );
		return isNaN( date.getTime() ) ? mysqlDatetime : date.toLocaleString();
	}

	// Mirrors sidebar.js's CHANGE_TYPE_META_KEY, but targets this file's own
	// [data-abds-seo-field] values instead of a post-meta key -- the two
	// surfaces restore the SAME field, just through different mechanisms
	// (editEntityRecord() there, a direct DOM .value assignment here).
	const CHANGE_TYPE_FIELD = {
		seo_title: 'title',
		meta_description: 'description',
		focus_keyword: 'keyword',
		ai_applied_meta_description: 'description',
	};

	/**
	 * Renders one changes-log entry as a DOM node -- createElement/textContent
	 * throughout (matching this file's own established pattern elsewhere,
	 * e.g. renderRecommendation()), never innerHTML with entry field values:
	 * before_value/after_value/user_name are real, unescaped user/API data.
	 *
	 * @param {Object}   entry  One /changes-log list item.
	 * @param {Function} onUndo Called with entry.id when "Roll back" is clicked.
	 * @return {HTMLElement} The entry's DOM node.
	 */
	function renderChangesLogEntry( entry, onUndo ) {
		const wrap = document.createElement( 'div' );
		wrap.className = 'abds-seo-history-entry';

		const meta = document.createElement( 'div' );
		meta.className = 'abds-seo-history-meta';
		const labels = L10N.historyChangeTypeLabels || {};
		let metaText =
			( labels[ entry.change_type ] || entry.change_type ) +
			' — ' +
			formatHistoryDate( entry.created_at );
		if ( entry.user_name ) {
			metaText += ' (' + entry.user_name + ')';
		}
		meta.textContent = metaText;
		wrap.appendChild( meta );

		const values = document.createElement( 'div' );
		values.className = 'abds-seo-history-values';
		const emptyLabel = L10N.historyEmptyValue || '(empty)';

		const before = document.createElement( 'span' );
		before.className = 'abds-seo-history-before';
		before.textContent = entry.before_value || emptyLabel;
		values.appendChild( before );

		values.appendChild( document.createTextNode( ' → ' ) );

		const after = document.createElement( 'span' );
		after.className = 'abds-seo-history-after';
		after.textContent = entry.after_value || emptyLabel;
		values.appendChild( after );

		wrap.appendChild( values );

		const button = document.createElement( 'button' );
		button.type = 'button';
		button.className = 'button button-secondary';
		button.textContent = L10N.historyRollBack || 'Roll back';
		button.addEventListener( 'click', function () {
			button.disabled = true;
			onUndo( entry.id ).finally( function () {
				button.disabled = false;
			} );
		} );
		wrap.appendChild( button );

		return wrap;
	}

	/**
	 * Wires the change-history <details> panel: fetches the log once on
	 * load (native <details> stays cheap to have on the page even if the
	 * user never opens it -- no lazy-fetch-on-toggle here, unlike
	 * SerpCompetitorsPanel's Gutenberg counterpart, since this list is
	 * already fetched, not billed per-request against a paid API).
	 *
	 * @param {Document} scope Document (or a fragment) to search within.
	 */
	function setupChangesLog( scope ) {
		const container = scope.querySelector( '[data-abds-seo-history]' );
		const list = container
			? container.querySelector( '[data-abds-seo-history-list]' )
			: null;

		if ( ! container || ! list || ! L10N.changesLogUrl ) {
			return;
		}

		function renderList( entries ) {
			list.innerHTML = '';
			if ( ! entries || 0 === entries.length ) {
				const empty = document.createElement( 'p' );
				empty.className = 'abds-seo-history-empty';
				empty.textContent =
					L10N.historyEmpty || 'The change history is empty.';
				list.appendChild( empty );
				return;
			}
			entries.forEach( function ( entry ) {
				list.appendChild( renderChangesLogEntry( entry, handleUndo ) );
			} );
		}

		function fetchLog() {
			return fetch( L10N.changesLogUrl, {
				headers: { 'X-WP-Nonce': L10N.restNonce },
			} )
				.then( function ( response ) {
					return response.ok ? response.json() : [];
				} )
				.then( renderList )
				.catch( function () {} );
		}

		function handleUndo( id ) {
			return fetch( L10N.changesLogUndoBaseUrl + '/' + id + '/undo', {
				method: 'POST',
				headers: { 'X-WP-Nonce': L10N.restNonce },
			} )
				.then( function ( response ) {
					return response.json();
				} )
				.then( function ( result ) {
					const fieldName = CHANGE_TYPE_FIELD[ result.change_type ];
					const target = fieldName
						? document.querySelector(
								'[data-abds-seo-field="' + fieldName + '"]'
						  )
						: null;
					if ( target ) {
						target.value = result.restored_value || '';
						// A scripted .value assignment fires no native event
						// on its own -- this is what setupLiveRecalculation()'s
						// own 'input' listener (and the char-count/gauge
						// listener below) are wired to react to, so a
						// rollback re-triggers the same live recalculation a
						// manual edit would, through the exact same path.
						target.dispatchEvent(
							new Event( 'input', { bubbles: true } )
						);
					}
					return fetchLog();
				} );
		}

		fetchLog();
	}

	document.addEventListener( 'DOMContentLoaded', function () {
		const root = document.querySelector( '[data-abds-seo-snippet]' );
		if ( root ) {
			const fields = root.querySelectorAll( '[data-abds-seo-field]' );
			fields.forEach( function ( field ) {
				const wrapper = field.closest( '.abds-seo-classic-field' );
				const countEl = wrapper
					? wrapper.querySelector( '[data-abds-seo-count]' )
					: null;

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
		}

		if ( document.querySelector( '[data-abds-seo-live-result]' ) ) {
			setupLiveRecalculation( document );
		}

		setupBreakdownTogglePersistence( document );
		setupChangesLog( document );
	} );
} )();
