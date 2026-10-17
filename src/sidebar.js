import {
	useState,
	useEffect,
	useCallback,
	useMemo,
	useRef,
} from '@wordpress/element';
import {
	PanelBody,
	PanelRow,
	TextControl,
	TextareaControl,
	Spinner,
	Notice,
	Button,
} from '@wordpress/components';
import { useSelect, useDispatch } from '@wordpress/data';
import { store as editorStore, PluginPrePublishPanel } from '@wordpress/editor';
import { store as coreEditorStore } from '@wordpress/core-data';
import { store as blockEditorStore } from '@wordpress/block-editor';
import apiFetch from '@wordpress/api-fetch';
import { __, sprintf } from '@wordpress/i18n';
import { serialize } from '@wordpress/blocks';
import {
	SNIPPET_TITLE_MAX_WIDTH_PX,
	SNIPPET_DESCRIPTION_MAX_WIDTH_PX,
	truncateToPixelWidth,
} from './snippet-width';
import { pathMatches } from './block-match';

/**
 * Editor localisation (REST root, nonce, settings URL) from the free plugin.
 */
const EDITOR = ( typeof window !== 'undefined' && window.abdsSeoEditor ) || {};

/**
 * Builds a direct link to the license-server buy page for one tier, with
 * that tier and period already selected on load — the editor's teaser CTAs
 * skip the general pricing page and land straight there (see
 * ABDS_LS_Buy_Controller's ?tier=/?period=/?currency= support). No currency
 * selector exists in the editor, so this always requests USD; the buy page
 * silently falls back to UAH on its own if USD isn't available.
 *
 * @param {Object} args         Args.
 * @param {string} args.tier    Tier key ('pro' | 'business' | 'agency').
 * @param {string} args.content utm_content value identifying the CTA.
 * @return {string} The buy-page URL.
 */
function buildBuyUrl( { tier, content } ) {
	const base = EDITOR.buyUrlBase || 'https://license.abds-seo.com/buy/';
	const qs = [
		[ 'tier', tier ],
		[ 'period', 'monthly' ],
		[ 'currency', 'usd' ],
		[ 'utm_source', 'plugin' ],
		[ 'utm_medium', 'software' ],
		[ 'utm_content', content ],
	]
		.map( ( [ k, v ] ) => `${ k }=${ encodeURIComponent( v ) }` )
		.join( '&' );

	return `${ base }?${ qs }`;
}

/**
 * The registry the Pro editor bundle fills with its premium sidebar sections
 * (KeywordMetrics, AiSuggest, SerpCompetitorsPanel, CtrTestPanel). The free
 * sidebar reads from it and renders whatever Pro registered; when the add-on is
 * absent the inline enhancements simply do not appear and the two standalone
 * panels show a short upgrade teaser instead — so the free bundle ships none of
 * the premium code, only the wiring that hosts it.
 *
 * @return {Object} The Pro sidebar component registry (empty when Pro is off).
 */
function proSidebar() {
	return ( typeof window !== 'undefined' && window.abdsSeoProSidebar ) || {};
}

/**
 * A short "available on a paid plan" panel shown in place of a premium sidebar
 * section when the Pro add-on is not installed — keeps the feature visible
 * rather than hiding it.
 *
 * @param {Object}      props          Props.
 * @param {string}      props.title    Panel title.
 * @param {JSX.Element} props.children Short benefit line.
 * @param {string}      props.tier     Minimum tier that unlocks this panel.
 * @param {string}      props.feature  Feature key, for the CTA's utm_content.
 * @return {JSX.Element} The teaser panel.
 */
function ProTeaser( { title, children, tier, feature } ) {
	return (
		<PanelBody title={ title } initialOpen={ false }>
			<p className="abds-seo-pro-teaser">
				{ children }{ ' ' }
				<a
					href={ buildBuyUrl( {
						tier,
						content: `editor-${ feature }`,
					} ) }
				>
					{ __( 'Upgrade plan', 'abds-seo' ) }
				</a>
			</p>
		</PanelBody>
	);
}

const TITLE_MAX = 60;
const DESCRIPTION_MAX = 160;

const ACTION_LABELS = {
	add: __( 'Add', 'abds-seo' ),
	adapt: __( 'Adapt', 'abds-seo' ),
	remove: __( 'Delete', 'abds-seo' ),
};

// Mirrors ABDS_SEO_Block_Recommendations' severity scale onto
// @wordpress/components' Notice statuses, so block-level recommendations
// use the same visual language as the plugin's other Notice-based UI
// (see the page-level recommendations below) rather than inventing a
// second color scheme.
const SEVERITY_TO_NOTICE_STATUS = {
	critical: 'error',
	warning: 'warning',
	info: 'info',
};

// Mirrors ABDS_SEO_Changes_Log::TRACKED_META_KEYS (PHP) — the changes-log
// only ever tracks these three plugin-owned meta fields, never Gutenberg
// block content (that's WP core's own post-revision system's job).
const CHANGE_TYPE_META_KEY = {
	seo_title: '_abds_seo_title',
	meta_description: '_abds_seo_description',
	focus_keyword: '_abds_seo_focus_keyword',
	// AI-applied variants undo into the same meta keys as manual edits.
	ai_applied_meta_description: '_abds_seo_description',
};

const CHANGE_TYPE_LABELS = {
	seo_title: __( 'SEO title', 'abds-seo' ),
	meta_description: __( 'Meta description', 'abds-seo' ),
	focus_keyword: __( 'Focus keyword', 'abds-seo' ),
	ai_applied_meta_description: __( 'Meta description (AI)', 'abds-seo' ),
};

// Block-recommendation issue codes that have an AI Fix, mapped to the
// suggestion_type POST /ai/suggest expects. Deliberately not every issue:
// list_empty needs the user's actual content (nothing to generate from),
// and heading rewrites are riskier than their SEO payoff — Stage 3 scope
// is alt text, meta description, and paragraph rewrites.
const AI_SUGGESTION_TYPE_BY_ISSUE = {
	image_missing_alt: 'alt_text',
	paragraph_too_long: 'rewrite_paragraph',
	first_paragraph_missing_keyword: 'rewrite_paragraph',
};

// Maps the analyzer's issue codes onto the prompt builder's rewrite-issue
// vocabulary (see ABDS_SEO_AI_Prompt_Builder::rewrite_paragraph_prompt()).
const AI_REWRITE_ISSUE_BY_ISSUE = {
	paragraph_too_long: 'paragraph_too_long',
	first_paragraph_missing_keyword: 'keyword_missing_in_text',
};

/**
 * Formats a MySQL "Y-m-d H:i:s" timestamp (current_time('mysql'), server
 * local time, no timezone marker) for display. Falls back to the raw
 * string if parsing fails rather than showing "Invalid Date".
 *
 * @param {string} mysqlDatetime Timestamp as stored in wp_abds_seo_changes_log.created_at.
 * @return {string} Locale-formatted date/time, or the original string.
 */
function formatHistoryDate( mysqlDatetime ) {
	const date = new Date( mysqlDatetime.replace( ' ', 'T' ) );

	return isNaN( date.getTime() ) ? mysqlDatetime : date.toLocaleString();
}

function ChangesLogEntry( { entry, onUndo } ) {
	return (
		<div className="abds-seo-history-entry">
			<div className="abds-seo-history-meta">
				<strong>
					{ CHANGE_TYPE_LABELS[ entry.change_type ] ||
						entry.change_type }
				</strong>
				{ ' — ' }
				{ formatHistoryDate( entry.created_at ) }
				{ entry.user_name ? ` (${ entry.user_name })` : '' }
			</div>
			<div className="abds-seo-history-values">
				<span className="abds-seo-history-before">
					{ entry.before_value || __( '(empty)', 'abds-seo' ) }
				</span>
				{ ' → ' }
				<span className="abds-seo-history-after">
					{ entry.after_value || __( '(empty)', 'abds-seo' ) }
				</span>
			</div>
			<Button variant="secondary" onClick={ () => onUndo( entry.id ) }>
				{ __( 'Roll back', 'abds-seo' ) }
			</Button>
		</div>
	);
}

/**
 * Depth-first-flattens the editor's own block tree, mirroring
 * ABDS_SEO_Block_Recommendations::flatten() on the backend so both sides
 * compute the same block_path for the same block. The editor's
 * getBlocks() tree never contains the null-blockName "freeform
 * whitespace between blocks" entries parse_blocks() inserts server-side
 * (that whitespace is purely a side effect of parsing serialized HTML),
 * so — unlike a naive raw-array-index walk — this needs no special
 * casing to line up: every entry here is already a real block.
 *
 * @param {Array}    blocks Blocks at the current level (from getBlocks()).
 * @param {number[]} prefix Path prefix accumulated from parent levels.
 * @return {Array<{path: number[], clientId: string, name: string, block: Object}>} Flattened real blocks with their computed paths.
 */
function flattenBlocks( blocks, prefix = [] ) {
	const flat = [];

	blocks.forEach( ( block, index ) => {
		const path = [ ...prefix, index ];

		flat.push( {
			path,
			clientId: block.clientId,
			name: block.name,
			block,
		} );

		if ( block.innerBlocks && block.innerBlocks.length > 0 ) {
			flat.push( ...flattenBlocks( block.innerBlocks, path ) );
		}
	} );

	return flat;
}

/**
 * Best-effort plain-text extraction, used by the content_snippet fallback
 * match below and by the AI Fix flow as the block's source text. Only
 * text-bearing blocks (paragraph/heading) store their text in a `content`
 * RichText attribute; other block types (e.g. core/image) return an empty
 * string here, same as the backend's own content_snippet for those types.
 *
 * In current Gutenberg the in-memory `content` attribute is a RichTextData
 * object, not a string (only older versions/fresh string-built blocks keep
 * a plain string) — String() covers both, since RichTextData's toString()
 * returns its HTML. A `typeof === 'string'` guard here used to silently
 * return '' for every RichTextData block, which sent empty paragraphs to
 * the AI provider.
 *
 * @param {Object} block Editor block object.
 * @return {string} Plain, tag-free text.
 */
function getBlockPlainText( block ) {
	const content = block?.attributes?.content;

	if ( content === null || content === undefined ) {
		return '';
	}

	return String( content )
		.replace( /<[^>]*>/g, ' ' )
		.replace( /\s+/g, ' ' )
		.trim();
}

/**
 * Resolves a block_recommendations entry to a live clientId: first by
 * matching block_path + block_type exactly, then — if the block tree has
 * changed since the analysis ran (edits between analysis and viewing) —
 * falling back to a content_snippet substring match within blocks of the
 * same type. Returns null rather than guessing when neither matches, per
 * the agreed design: the recommendation stays visible in the list, just
 * without a clickable/highlightable block.
 *
 * @param {Array}  flatBlocks     Flattened editor block tree (see flattenBlocks()).
 * @param {Object} recommendation One block_recommendations entry from the REST response.
 * @return {?string} Matching clientId, or null.
 */
function findMatchingClientId( flatBlocks, recommendation ) {
	const {
		block_path: path,
		block_type: type,
		content_snippet: snippet,
	} = recommendation;

	const byPath = flatBlocks.find(
		( entry ) => entry.name === type && pathMatches( entry.path, path )
	);
	if ( byPath ) {
		return byPath.clientId;
	}

	if ( snippet ) {
		const bySnippet = flatBlocks.find(
			( entry ) =>
				entry.name === type &&
				getBlockPlainText( entry.block ).includes( snippet )
		);
		if ( bySnippet ) {
			return bySnippet.clientId;
		}
	}

	return null;
}

function BlockRecommendationItem( { recommendation, clientId, onSelect, ai } ) {
	const status =
		SEVERITY_TO_NOTICE_STATUS[ recommendation.severity ] || 'info';

	return (
		<Notice
			status={ status }
			isDismissible={ false }
			className="abds-seo-block-rec"
		>
			{ clientId ? (
				<Button variant="link" onClick={ onSelect }>
					{ recommendation.suggestion }
				</Button>
			) : (
				recommendation.suggestion
			) }
			{ ai }
		</Notice>
	);
}

function SnippetPreview( { title, description, url } ) {
	// Recomputed on every render from the same live title/description state
	// the input fields already write to on every keystroke (see
	// updateMeta() below) — no separate debounce/state needed, canvas
	// measurement is cheap enough to just run inline.
	const displayTitle = useMemo(
		() =>
			truncateToPixelWidth( title || '', SNIPPET_TITLE_MAX_WIDTH_PX )
				.text,
		[ title ]
	);
	const displayDescription = useMemo(
		() =>
			truncateToPixelWidth(
				description || '',
				SNIPPET_DESCRIPTION_MAX_WIDTH_PX
			).text,
		[ description ]
	);

	return (
		<div className="abds-seo-snippet-preview">
			<div className="abds-seo-snippet-title">
				{ displayTitle || __( '(No title)', 'abds-seo' ) }
			</div>
			<div className="abds-seo-snippet-url">{ url }</div>
			<div className="abds-seo-snippet-description">
				{ displayDescription || __( '(No description)', 'abds-seo' ) }
			</div>
		</div>
	);
}

/**
 * Char-count readout plus an animated fill gauge underneath: the bar's
 * width is a plain CSS transition off a percentage computed on every
 * render (no requestAnimationFrame needed here — a width transition on a
 * value that changes on every keystroke is exactly what CSS transitions
 * are for), coloured by state (fits / near-limit / too-long) via the same
 * good/ok/poor bands used everywhere else in the plugin.
 *
 * @param {Object} props
 * @param {string} props.value The current (possibly unsaved) field value.
 * @param {number} props.max   The recommended max length for this field.
 * @return {JSX.Element} The char-count readout with its fill gauge.
 */
function CharCount( { value, max } ) {
	const length = ( value || '' ).length;
	const over = length > max;
	const ratio = max > 0 ? length / max : 0;
	let state = 'good';
	if ( over ) {
		state = 'poor';
	} else if ( ratio >= 0.8 ) {
		state = 'ok';
	}
	const fillPercent = Math.min( 100, ratio * 100 );

	return (
		<span className="abds-seo-char-count-wrap">
			<span
				className={ 'abds-seo-char-count' + ( over ? ' is-over' : '' ) }
			>
				{ sprintf( '%1$d / %2$d', length, max ) }
			</span>
			<span className="abds-seo-char-gauge">
				<span
					className={ `abds-seo-char-gauge__fill abds-seo-char-gauge__fill--${ state }` }
					style={ {
						'--abds-seo-char-gauge-ratio': fillPercent / 100,
					} }
				/>
			</span>
		</span>
	);
}

/**
 * Live content analysis: re-scores whenever the focus keyword, SEO title,
 * SEO description, or the block content itself changes — against the
 * EDITED (possibly unsaved) values, via POST /content-analysis-preview,
 * which never persists to wp_abds_seo_page_scores (see
 * ABDS_SEO_Content_Analyzer::preview()). Shared between the main sidebar
 * and PrePublishWarning (see below) — both need the same data shape for
 * the same inputs, so this is one hook rather than two copies of the
 * same effect.
 *
 * `debounceMs` controls how this is used: the main sidebar (typing, on
 * every keystroke touching a watched field) passes a real delay so a
 * fetch doesn't fire per-keystroke; PrePublishWarning (a discrete,
 * deliberate moment — about to publish, not mid-type) passes 0 for an
 * immediate check against whatever's live right now.
 *
 * @param {?number} postId       Current post ID.
 * @param {Object}  fields       { keyword, title, description, content }: current (possibly unsaved) field values.
 * @param {number}  [debounceMs] Delay before firing the request after the last change. 0 = immediate.
 * @return {{analysis: ?Object, isLoading: boolean}} Latest analysis (null until first result) and loading state.
 */
function useContentAnalysis( postId, fields, debounceMs = 0 ) {
	const { keyword, title, description, content } = fields;
	const [ analysis, setAnalysis ] = useState( null );
	const [ isLoading, setIsLoading ] = useState( false );
	const timerRef = useRef( null );

	useEffect( () => {
		if ( timerRef.current ) {
			clearTimeout( timerRef.current );
		}

		if ( ! postId || ! keyword ) {
			setAnalysis( null );
			return;
		}

		const controller = new AbortController();

		const run = () => {
			setIsLoading( true );
			apiFetch( {
				path: '/abds-seo/v1/content-analysis-preview',
				method: 'POST',
				data: {
					post_id: postId,
					keyword,
					title,
					description,
					content,
				},
				signal: controller.signal,
			} )
				.then( ( result ) => setAnalysis( result ) )
				.catch( () => {} )
				.finally( () => setIsLoading( false ) );
		};

		if ( debounceMs > 0 ) {
			timerRef.current = setTimeout( run, debounceMs );
		} else {
			run();
		}

		return () => {
			controller.abort();
			if ( timerRef.current ) {
				clearTimeout( timerRef.current );
			}
		};
	}, [ postId, keyword, title, description, content, debounceMs ] );

	return { analysis, isLoading };
}

/**
 * How long to wait after the last edit before re-scoring — long enough
 * that a fetch never fires mid-sentence, short enough that the feedback
 * still reads as "live" once you pause. ~1-2s per spec; 1400ms split the
 * difference.
 */
const LIVE_ANALYSIS_DEBOUNCE_MS = 1400;

/**
 * Same three bands as ABDS_SEO_Content_Analyzer::categorize_score() (good
 * >= 80, ok >= 60, else poor) — kept in sync by hand since PHP's own
 * thresholds are filterable (abds_seo_good_score_threshold /
 * abds_seo_prepublish_threshold) and a JS build has no way to read a PHP
 * filter's runtime value; 80/60 are also both filters' documented defaults.
 *
 * @param {number} score 0-100 content score.
 * @return {'good'|'ok'|'poor'} Band name, used as a CSS modifier class.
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
 * How long a "just resolved" recommendation stays visible, recoloured with
 * a checkmark, before it's dropped from the list — long enough to actually
 * see the cause-and-effect ("I fixed it, it turned green"), short enough
 * not to clutter the panel once the point's made.
 */
const RESOLVED_RECOMMENDATION_LINGER_MS = 2500;

/**
 * Tracks recommendations that just disappeared between one analysis result
 * and the next (identified by `target`, a stable slug — see
 * ABDS_SEO_Content_Analyzer::build_recommendations()) so the UI can show
 * them recolouring into a "done" state for a beat instead of just vanishing
 * — the causality ("I fixed it → it went green") is the whole point, per
 * spec. Returns the current still-open recommendations unchanged plus a
 * `resolved` list of items to render as transiently-done.
 *
 * @param {Array} recommendations Current `analysis.recommendations` (or undefined while loading).
 * @return {{resolved: Array}} Recently-resolved items, each `{...recommendation, resolvedAt}`.
 */
function useResolvedTransitions( recommendations ) {
	const prevTargetsRef = useRef( new Map() );
	const everSeenTargetsRef = useRef( new Set() );
	const [ resolved, setResolved ] = useState( [] );
	const [ fixedCount, setFixedCount ] = useState( 0 );
	const [ totalCount, setTotalCount ] = useState( 0 );

	useEffect( () => {
		if ( ! recommendations ) {
			return;
		}

		const currentByTarget = new Map(
			recommendations.map( ( rec ) => [ rec.target, rec ] )
		);
		currentByTarget.forEach( ( _rec, target ) =>
			everSeenTargetsRef.current.add( target )
		);
		setTotalCount( everSeenTargetsRef.current.size );

		const previousByTarget = prevTargetsRef.current;

		const newlyResolved = [];
		previousByTarget.forEach( ( rec, target ) => {
			if ( ! currentByTarget.has( target ) ) {
				newlyResolved.push( { ...rec, resolvedAt: Date.now() } );
			}
		} );

		prevTargetsRef.current = currentByTarget;

		if ( newlyResolved.length > 0 ) {
			setResolved( ( existing ) => [ ...existing, ...newlyResolved ] );
			setFixedCount( ( n ) => n + newlyResolved.length );

			newlyResolved.forEach( ( rec ) => {
				setTimeout( () => {
					setResolved( ( existing ) =>
						existing.filter(
							( item ) => item.target !== rec.target
						)
					);
				}, RESOLVED_RECOMMENDATION_LINGER_MS );
			} );
		}
	}, [ recommendations ] );

	return { resolved, fixedCount, totalCount };
}

/**
 * One-time, explicit-achievement-only confetti burst (Task B/C wow layer,
 * ABDS-SEO-TZ-SCORE-WOW-093.md — Mockup B, owner-approved as-is 21Aug26).
 * Deliberately narrow trigger: fires only on the actual transition INTO the
 * "good" band (not merely "score is currently good," which would refire on
 * every render/reload of an already-green post) and only once per post —
 * "routine, repeating" celebration was explicitly ruled out. Dedup is
 * localStorage-based (client-side, per browser) rather than a new post-meta
 * field/REST round trip: this is a decorative reward, not state that needs
 * to be correct across devices or survive a cache clear, so the simpler
 * mechanism is the right amount of engineering for what it's for.
 *
 * @param {number}  canvasSize   Canvas width/height in CSS pixels.
 * @param {boolean} reduceMotion Skip entirely under prefers-reduced-motion.
 * @return {(el: HTMLCanvasElement|null) => void} Ref callback for the canvas element.
 */
function useAchievementConfetti( canvasSize, reduceMotion ) {
	const canvasRef = useRef( null );

	const burst = useCallback( () => {
		const canvas = canvasRef.current;
		if ( ! canvas || reduceMotion ) {
			return;
		}
		const ctx = canvas.getContext( '2d' );
		const colors = [ '#ffd500', '#005bbb', '#007017' ];
		const center = canvasSize / 2;
		const particles = Array.from( { length: 22 }, ( _v, i ) => ( {
			x: center,
			y: center,
			vx: ( Math.random() - 0.5 ) * 6,
			vy: ( Math.random() - 1.3 ) * 6,
			size: 3 + Math.random() * 3,
			color: colors[ i % colors.length ],
			life: 1,
		} ) );

		const frame = () => {
			ctx.clearRect( 0, 0, canvasSize, canvasSize );
			let alive = false;
			particles.forEach( ( p ) => {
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
	}, [ canvasSize, reduceMotion ] );

	return { canvasRef, burst };
}

/**
 * Fires the achievement-confetti burst the first time (per post, per
 * browser) a score's band transitions INTO 'good' — not on every render
 * where the band already is 'good'. See useAchievementConfetti()'s docblock
 * for why the dedup is localStorage rather than server state.
 *
 * @param {?number}  postId Current post ID (dedup key scope).
 * @param {string}   band   Current score band ('good'|'ok'|'poor').
 * @param {Function} burst  Confetti trigger from useAchievementConfetti().
 */
function useCelebrateEnteringGreen( postId, band, burst ) {
	const prevBandRef = useRef( band );

	useEffect( () => {
		const enteredGreen = 'good' === band && 'good' !== prevBandRef.current;
		prevBandRef.current = band;

		if ( ! enteredGreen || ! postId ) {
			return;
		}

		const storageKey = `abds_seo_celebrated_green_${ postId }`;
		try {
			if ( window.localStorage.getItem( storageKey ) ) {
				return;
			}
			window.localStorage.setItem( storageKey, '1' );
		} catch ( e ) {
			// Storage unavailable (private browsing, quota) — celebrate
			// anyway rather than silently doing nothing; worst case it
			// repeats on a later visit, which is a minor cosmetic miss,
			// not a functional break.
		}
		burst();
	}, [ band, postId, burst ] );
}

/**
 * Animated SVG progress ring for the content score — the "hero moment" from
 * the owner-approved wow-layer mockup (Mockup B, ABDS-SEO-TZ-SCORE-WOW-093.md
 * Task B, locked in as-is 21Aug26). The fill sweeps and the number counts
 * from the previous value to the new one over ~600ms (requestAnimationFrame,
 * eased); the arc's stroke is a fixed poor→ok→good gradient (not a flat
 * per-band colour swap) so the ring itself reads as a "living dial," with
 * the exact band still conveyed precisely everywhere else (the number, the
 * breakdown list, badges). A one-time confetti burst fires the moment the
 * band first crosses into 'good' for this post (see
 * useCelebrateEnteringGreen()) — never on every already-green render. Skips
 * all animation, including confetti, for prefers-reduced-motion.
 *
 * @param {Object}  props
 * @param {number}  props.score  Content score to display — ALWAYS 0-100 (P3,
 *                               2026-09-05): ABDS_SEO_Content_Analyzer
 *                               normalizes at the point the score is born
 *                               (calculate_score()), specifically so this
 *                               ring (and every other consumer) never has to
 *                               know that a post lacking images/links scores
 *                               against a smaller raw denominator internally.
 *                               See ScoreBreakdown for the raw "N of M
 *                               points" figure that DOES vary.
 * @param {?number} props.postId Current post ID (confetti dedup scope).
 * @return {JSX.Element} The rendered progress ring.
 */
function ScoreRing( { score, postId } ) {
	const [ displayScore, setDisplayScore ] = useState( score );
	const rafRef = useRef( null );
	const prevScoreRef = useRef( score );
	const gradientIdRef = useRef(
		`abds-seo-ring-grad-${ Math.random().toString( 36 ).slice( 2 ) }`
	);
	const reduceMotion =
		typeof window !== 'undefined' &&
		window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
	const { canvasRef, burst } = useAchievementConfetti( 64, reduceMotion );

	useEffect( () => {
		if ( reduceMotion || prevScoreRef.current === score ) {
			setDisplayScore( score );
			prevScoreRef.current = score;
			return;
		}

		const from = prevScoreRef.current;
		const to = score;
		const duration = 600;
		const start = performance.now();

		const tick = ( now ) => {
			const t = Math.min( 1, ( now - start ) / duration );
			const eased = 1 - Math.pow( 1 - t, 3 );
			setDisplayScore( Math.round( from + ( to - from ) * eased ) );

			if ( t < 1 ) {
				rafRef.current = window.requestAnimationFrame( tick );
			} else {
				prevScoreRef.current = to;
			}
		};

		rafRef.current = window.requestAnimationFrame( tick );

		return () => {
			if ( rafRef.current ) {
				window.cancelAnimationFrame( rafRef.current );
			}
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps -- prevScoreRef intentionally not a dependency: it's the animation's own "where we started from" bookkeeping, updating it would restart the tween every render.
	}, [ score, reduceMotion ] );

	const radius = 26;
	const circumference = 2 * Math.PI * radius;
	const offset = circumference * ( 1 - displayScore / 100 );
	const band = scoreBand( displayScore );
	const gradientId = gradientIdRef.current;

	useCelebrateEnteringGreen( postId, band, burst );

	return (
		<div className={ `abds-seo-score-ring abds-seo-score-ring--${ band }` }>
			<canvas
				className="abds-seo-score-ring__confetti"
				ref={ canvasRef }
				width="64"
				height="64"
				aria-hidden="true"
			/>
			<svg
				className="abds-seo-score-ring__svg"
				viewBox="0 0 64 64"
				width="64"
				height="64"
				aria-hidden="true"
			>
				<defs>
					<linearGradient
						id={ gradientId }
						x1="0%"
						y1="0%"
						x2="100%"
						y2="100%"
					>
						<stop offset="0%" stopColor="#b32d2e" />
						<stop offset="50%" stopColor="#e0b83e" />
						<stop offset="100%" stopColor="#007017" />
					</linearGradient>
				</defs>
				<circle
					className="abds-seo-score-ring__track"
					cx="32"
					cy="32"
					r={ radius }
				/>
				<circle
					className="abds-seo-score-ring__fill"
					cx="32"
					cy="32"
					r={ radius }
					stroke={ `url(#${ gradientId })` }
					style={ {
						strokeDasharray: `${ circumference } ${ circumference }`,
						strokeDashoffset: offset,
					} }
				/>
			</svg>
			<span className="abds-seo-score-ring__value">{ displayScore }</span>
		</div>
	);
}

/**
 * "What the score is made of" disclosure (Task A6,
 * ABDS-SEO-TZ-SCORE-WOW-093.md) — one row per scoring input straight from
 * ABDS_SEO_Content_Analyzer::build_score_breakdown(), so the list can never
 * drift out of sync with the actual formula the way a hand-written
 * duplicate of the check list would. A plain native <details>/<summary>
 * rather than a WordPress disclosure component: no extra state to manage,
 * keyboard/screen-reader behaviour comes for free, and it nests cleanly
 * inside the surrounding PanelBody.
 *
 * @param {Object}                                                           props
 * @param {Array<{key:string,label:string,points:number,max_points:number}>} props.items  Breakdown rows.
 * @param {?number}                                                          props.points Raw earned points these
 *                                                                                        rows sum to (analysis.content_score_points) — NOT the
 *                                                                                        normalized 0-100 content_score shown in ScoreRing (P3,
 *                                                                                        2026-09-05): the two numbers deliberately no longer
 *                                                                                        match when a check is excluded, so the header spells
 *                                                                                        out "N of M points" explicitly rather than leaving the
 *                                                                                        reader to reconcile a smaller raw total against the
 *                                                                                        normalized ring on their own.
 * @param {?number}                                                          props.max    Points possible
 *                                                                                        these rows sum to (analysis.content_score_max).
 * @return {?JSX.Element} The disclosure, or null when there's nothing to show yet.
 */
function ScoreBreakdown( { items, points, max } ) {
	if ( ! items || 0 === items.length ) {
		return null;
	}

	const hasTotals = 'number' === typeof points && 'number' === typeof max;

	return (
		<details className="abds-seo-score-breakdown">
			<summary className="abds-seo-score-breakdown__summary">
				{ hasTotals
					? sprintf(
							/* translators: 1: raw points earned, 2: raw points possible. */
							__(
								'What the score is made of (%1$d of %2$d points)',
								'abds-seo'
							),
							points,
							max
					  )
					: __( 'What the score is made of', 'abds-seo' ) }
			</summary>
			<ul className="abds-seo-score-breakdown__list">
				{ items.map( ( item ) => {
					let state = 'empty';
					if ( item.points >= item.max_points ) {
						state = 'full';
					} else if ( item.points > 0 ) {
						state = 'partial';
					}

					return (
						<li
							key={ item.key }
							className={ `abds-seo-score-breakdown__item abds-seo-score-breakdown__item--${ state }` }
						>
							<span
								className="abds-seo-score-breakdown__icon"
								aria-hidden="true"
							>
								{ 'full' === state && '✓' }
								{ 'partial' === state && '±' }
								{ 'empty' === state && '✕' }
							</span>
							<span className="abds-seo-score-breakdown__label">
								{ item.label }
							</span>
							<span className="abds-seo-score-breakdown__points">
								{ sprintf(
									/* translators: 1: points earned, 2: points possible. */
									__( '%1$d/%2$d', 'abds-seo' ),
									item.points,
									item.max_points
								) }
							</span>
						</li>
					);
				} ) }
			</ul>
		</details>
	);
}

/**
 * PluginPrePublishPanel: warns (never blocks) when content_score is below
 * the abds_seo_prepublish_threshold-filtered threshold, listing the most
 * important unresolved recommendations. Runs its own useContentAnalysis()
 * call rather than sharing AbdsSeoSidebar's state — the pre-publish flyout
 * and the main sidebar aren't guaranteed to both be mounted/visible at the
 * same time, and duplicating one cheap fetch is simpler than introducing a
 * shared store just for this.
 */
export function PrePublishWarning() {
	const postId = useSelect(
		( select ) => select( editorStore ).getCurrentPostId(),
		[]
	);
	const postType = useSelect(
		( select ) => select( editorStore ).getCurrentPostType(),
		[]
	);
	const meta = useSelect(
		( select ) =>
			select( coreEditorStore ).getEditedEntityRecord(
				'postType',
				postType,
				postId
			)?.meta,
		[ postType, postId ]
	);
	const blocks = useSelect(
		( select ) => select( blockEditorStore ).getBlocks(),
		[]
	);
	const focusKeyword = meta?._abds_seo_focus_keyword || '';
	const seoTitle = meta?._abds_seo_title || '';
	const seoDescription = meta?._abds_seo_description || '';
	const content = useMemo( () => serialize( blocks ), [ blocks ] );

	// debounceMs: 0 — this is a discrete "about to publish" moment, not
	// mid-typing feedback, so it should reflect what's live right now.
	const { analysis } = useContentAnalysis(
		postId,
		{
			keyword: focusKeyword,
			title: seoTitle,
			description: seoDescription,
			content,
		},
		0
	);

	if ( ! analysis ) {
		return null;
	}

	// P3 (2026-09-04): content_score === null means the analysis genuinely
	// couldn't read the page's content — comparing null to a numeric
	// threshold (JS coerces null to 0) would show a false "score 0, badly
	// below threshold" warning here, the exact silent-failure this backlog
	// item exists to close. Surfaced instead, right before publish — the
	// highest-visibility moment to say "this couldn't be checked" — rather
	// than silently letting the page go out unverified.
	if ( null === analysis.content_score ) {
		return (
			<PluginPrePublishPanel
				title={ __( 'ABDS SEO', 'abds-seo' ) }
				initialOpen={ true }
			>
				<Notice status="warning" isDismissible={ false }>
					{ __(
						"Could not analyze this page's content, so its SEO score could not be checked before publishing.",
						'abds-seo'
					) }
				</Notice>
			</PluginPrePublishPanel>
		);
	}

	if (
		typeof analysis.prepublish_threshold !== 'number' ||
		analysis.content_score >= analysis.prepublish_threshold
	) {
		return null;
	}

	const blockIssues = ( analysis.block_recommendations || [] ).filter(
		( rec ) => 'info' !== rec.severity
	);
	const topItems = [
		...( analysis.recommendations || [] ).map( ( rec ) => rec.message ),
		...blockIssues.map( ( rec ) => rec.suggestion ),
	].slice( 0, 5 );

	return (
		<PluginPrePublishPanel
			title={ __( 'ABDS SEO', 'abds-seo' ) }
			initialOpen={ true }
		>
			<Notice status="warning" isDismissible={ false }>
				{ sprintf(
					/* translators: 1: current content score, 2: minimum recommended score. */
					__(
						'Content SEO score %1$d is below the recommended threshold %2$d.',
						'abds-seo'
					),
					analysis.content_score,
					analysis.prepublish_threshold
				) }
			</Notice>
			<ul className="abds-seo-prepublish-list">
				{ topItems.map( ( message, index ) => (
					<li key={ index }>{ message }</li>
				) ) }
			</ul>
		</PluginPrePublishPanel>
	);
}

function NoopSection() {
	return null;
}

function SerpTeaser() {
	return (
		<ProTeaser
			title={ __( 'Competitors in search', 'abds-seo' ) }
			tier="pro"
			feature="serp"
		>
			{ __(
				'See who ranks for your focus keyword and how your page compares.',
				'abds-seo'
			) }
		</ProTeaser>
	);
}

function CtrTeaser() {
	return (
		<ProTeaser
			title={ __( 'CTR title testing', 'abds-seo' ) }
			tier="pro"
			feature="ctr-test"
		>
			{ __(
				'Test title and description variants and keep the best click-through rate.',
				'abds-seo'
			) }
		</ProTeaser>
	);
}

function LinkSuggestTeaser() {
	return (
		<ProTeaser
			title={ __( 'Suggest internal links', 'abds-seo' ) }
			tier="pro"
			feature="link-suggest"
		>
			{ __(
				'Get AI-suggested internal links for this page, with one click to insert or skip each one.',
				'abds-seo'
			) }
		</ProTeaser>
	);
}

export default function AbdsSeoSidebar() {
	// The Pro editor bundle registers its premium sections on window and fires
	// 'abds-seo-pro-ready'; re-render on it (Pro can load after this mounts),
	// then resolve each section to the Pro component or a free fallback, so the
	// JSX below is identical whether or not the add-on is installed.
	const [ , bumpPro ] = useState( 0 );
	useEffect( () => {
		const onReady = () => bumpPro( ( n ) => n + 1 );
		window.addEventListener( 'abds-seo-pro-ready', onReady );
		return () =>
			window.removeEventListener( 'abds-seo-pro-ready', onReady );
	}, [] );
	const Pro = proSidebar();
	const KeywordMetrics = Pro.KeywordMetrics || NoopSection;
	const FocusKeywordChips = Pro.FocusKeywordChips || null;
	const AiSuggest = Pro.AiSuggest || NoopSection;
	const SerpCompetitorsPanel = Pro.SerpCompetitorsPanel || SerpTeaser;
	const CtrTestPanel = Pro.CtrTestPanel || CtrTeaser;
	const LinkSuggestPanel = Pro.LinkSuggestPanel || LinkSuggestTeaser;

	const postId = useSelect(
		( select ) => select( editorStore ).getCurrentPostId(),
		[]
	);
	const postType = useSelect(
		( select ) => select( editorStore ).getCurrentPostType(),
		[]
	);
	const permalink = useSelect(
		( select ) => select( editorStore ).getPermalink(),
		[]
	);
	const meta = useSelect(
		( select ) =>
			select( coreEditorStore ).getEditedEntityRecord(
				'postType',
				postType,
				postId
			)?.meta,
		[ postType, postId ]
	);
	const blocks = useSelect(
		( select ) => select( blockEditorStore ).getBlocks(),
		[]
	);
	const { editEntityRecord } = useDispatch( coreEditorStore );
	const { selectBlock, updateBlockAttributes } =
		useDispatch( blockEditorStore );

	const flatBlocks = useMemo( () => flattenBlocks( blocks ), [ blocks ] );
	const serializedContent = useMemo( () => serialize( blocks ), [ blocks ] );

	const focusKeyword = meta?._abds_seo_focus_keyword || '';
	const secondaryKeywords = Array.isArray(
		meta?._abds_seo_secondary_keywords
	)
		? meta._abds_seo_secondary_keywords
		: [];
	const seoTitle = meta?._abds_seo_title || '';
	const seoDescription = meta?._abds_seo_description || '';

	const updateMeta = useCallback(
		( key, value ) => {
			editEntityRecord( 'postType', postType, postId, {
				meta: { ...meta, [ key ]: value },
			} );
		},
		[ editEntityRecord, postType, postId, meta ]
	);

	// Live, debounced re-score: any change to the keyword, the SEO title/
	// description fields, or the block content itself queues a re-fetch
	// LIVE_ANALYSIS_DEBOUNCE_MS after the last change, not on every
	// keystroke — see useContentAnalysis()'s own docblock.
	const { analysis, isLoading } = useContentAnalysis(
		postId,
		{
			keyword: focusKeyword,
			title: seoTitle,
			description: seoDescription,
			content: serializedContent,
		},
		LIVE_ANALYSIS_DEBOUNCE_MS
	);
	const {
		resolved: resolvedRecommendations,
		fixedCount,
		totalCount,
	} = useResolvedTransitions( analysis?.recommendations );

	const [ changesLog, setChangesLog ] = useState( [] );

	const fetchChangesLog = useCallback( () => {
		if ( ! postId ) {
			return;
		}

		apiFetch( { path: `/abds-seo/v1/changes-log/${ postId }` } )
			.then( ( result ) => setChangesLog( result ) )
			.catch( () => {} );
	}, [ postId ] );

	useEffect( () => {
		fetchChangesLog();
	}, [ fetchChangesLog ] );

	// The panel's own edits to SEO title/description/focus keyword are
	// saved through the editor's normal "Update"/"Save" action, not a
	// bespoke REST call this component controls — so the only way to know
	// a save (and therefore a possible new changes-log row) happened is to
	// watch the editor's own save-lifecycle selectors.
	const isSavingPost = useSelect(
		( select ) => select( editorStore ).isSavingPost(),
		[]
	);
	const didPostSaveRequestSucceed = useSelect(
		( select ) => select( editorStore ).didPostSaveRequestSucceed(),
		[]
	);
	const wasSavingRef = useRef( false );

	useEffect( () => {
		if (
			wasSavingRef.current &&
			! isSavingPost &&
			didPostSaveRequestSucceed
		) {
			fetchChangesLog();
		}
		wasSavingRef.current = isSavingPost;
	}, [ isSavingPost, didPostSaveRequestSucceed, fetchChangesLog ] );

	// update_post_meta() runs server-side (see ABDS_SEO_Rest_Controller::undo_change()),
	// bypassing the editor's own save flow entirely — so the editor's local
	// draft state has to be told about the restored value too. Without
	// this, the visible field would still show the pre-undo value, and
	// hitting "Update" afterwards without touching that field would
	// silently overwrite the undo with the stale draft.
	const handleUndo = useCallback(
		( id ) => {
			apiFetch( {
				path: `/abds-seo/v1/changes-log/${ id }/undo`,
				method: 'POST',
			} )
				.then( ( result ) => {
					const metaKey = CHANGE_TYPE_META_KEY[ result.change_type ];
					if ( metaKey ) {
						updateMeta( metaKey, result.restored_value );
					}
					fetchChangesLog();
				} )
				.catch( () => {} );
		},
		[ updateMeta, fetchChangesLog ]
	);

	return (
		<>
			{ FocusKeywordChips && (
				<FocusKeywordChips
					postId={ postId }
					primaryKeyword={ focusKeyword }
					secondaryKeywords={ secondaryKeywords }
					onChangeKeywords={ ( list ) =>
						editEntityRecord( 'postType', postType, postId, {
							meta: {
								...meta,
								_abds_seo_focus_keyword: list[ 0 ] || '',
								_abds_seo_secondary_keywords: list.slice( 1 ),
							},
						} )
					}
					title={ seoTitle }
					description={ seoDescription }
					content={ serializedContent }
				/>
			) }
			<PanelBody
				title={
					FocusKeywordChips
						? __( 'Keyword analysis', 'abds-seo' )
						: __( 'Focus keyword', 'abds-seo' )
				}
				initialOpen={ true }
			>
				{ ! FocusKeywordChips && (
					<PanelRow>
						<TextControl
							label={ __( 'Keyword', 'abds-seo' ) }
							value={ focusKeyword }
							onChange={ ( value ) =>
								updateMeta( '_abds_seo_focus_keyword', value )
							}
						/>
					</PanelRow>
				) }
				<KeywordMetrics
					postId={ postId }
					keyword={ focusKeyword }
					onSelect={ ( value ) =>
						updateMeta( '_abds_seo_focus_keyword', value )
					}
				/>
				{ isLoading && ! analysis && <Spinner /> }
				{ analysis && null === analysis.content_score && (
					<Notice status="warning" isDismissible={ false }>
						{ __(
							"Could not analyze this page's content. The plugin could not read what a visitor actually sees — the page's template or builder may render content outside what a normal fetch can follow. No SEO score for now.",
							'abds-seo'
						) }
						{ isLoading && (
							<span className="abds-seo-score-row__updating">
								{ ' ' }
								{ __( 'Rechecking…', 'abds-seo' ) }
							</span>
						) }
					</Notice>
				) }
				{ analysis && null !== analysis.content_score && (
					<>
						<PanelRow className="abds-seo-score-row">
							<ScoreRing
								score={ analysis.content_score }
								postId={ postId }
							/>
							<span className="abds-seo-score-row__label">
								{ __( 'Content SEO score', 'abds-seo' ) }
								{ isLoading && (
									<span className="abds-seo-score-row__updating">
										{ __( 'updating…', 'abds-seo' ) }
									</span>
								) }
								{ totalCount > 0 && (
									<span className="abds-seo-fix-counter">
										{ sprintf(
											/* translators: 1: recommendations fixed so far, 2: recommendations seen so far. */
											__(
												'Fixed %1$d of %2$d',
												'abds-seo'
											),
											fixedCount,
											totalCount
										) }
									</span>
								) }
							</span>
						</PanelRow>
						<ScoreBreakdown
							items={ analysis.score_breakdown }
							points={ analysis.content_score_points }
							max={ analysis.content_score_max }
						/>
						<PanelRow>
							{ __( 'Keyword density:', 'abds-seo' ) }
							&nbsp;{ analysis.keyword_density }%
						</PanelRow>
						{ analysis.recommendations?.map( ( rec ) => (
							<Notice
								key={ rec.target }
								status="warning"
								isDismissible={ false }
							>
								<strong>
									{ ACTION_LABELS[ rec.action ] ||
										rec.action }
									:
								</strong>{ ' ' }
								{ rec.message }
							</Notice>
						) ) }
						{ resolvedRecommendations.map( ( rec ) => (
							<Notice
								key={ rec.target }
								status="success"
								isDismissible={ false }
								className="abds-seo-recommendation--resolved"
							>
								<span className="abds-seo-recommendation--resolved__tick">
									✓
								</span>{ ' ' }
								{ rec.message }
							</Notice>
						) ) }
						{ analysis.recommendations?.length === 0 &&
							resolvedRecommendations.length === 0 && (
								<Notice
									status="success"
									isDismissible={ false }
								>
									{ __( 'Core checks passed.', 'abds-seo' ) }
								</Notice>
							) }
					</>
				) }
			</PanelBody>

			<PanelBody
				title={ __( 'Block-level recommendations', 'abds-seo' ) }
				initialOpen={ true }
			>
				{ ! analysis && ! isLoading && (
					<p>
						{ __(
							'Enter a focus keyword to see block-level recommendations.',
							'abds-seo'
						) }
					</p>
				) }
				{ analysis?.block_recommendations?.length === 0 && (
					<Notice status="success" isDismissible={ false }>
						{ __( 'No block-level issues found.', 'abds-seo' ) }
					</Notice>
				) }
				{ analysis?.block_recommendations?.map( ( rec, index ) => {
					const clientId = findMatchingClientId( flatBlocks, rec );
					const suggestionType =
						AI_SUGGESTION_TYPE_BY_ISSUE[ rec.issue ];

					// The AI Fix needs a resolvable live block to read the
					// draft-state source text from and to apply into — a
					// recommendation whose block no longer matches stays
					// visible but without the AI button, same rule as
					// click-to-scroll.
					let ai = null;
					if ( suggestionType && clientId ) {
						const getEntry = () =>
							flatBlocks.find(
								( entry ) => entry.clientId === clientId
							);

						const getRequest = () => {
							const entry = getEntry();
							if ( suggestionType === 'alt_text' ) {
								const position = flatBlocks.indexOf( entry );
								const neighbours = [
									flatBlocks[ position - 1 ],
									flatBlocks[ position + 1 ],
								]
									.filter( Boolean )
									.map( ( e ) =>
										getBlockPlainText( e.block )
									)
									.join( ' ' )
									.slice( 0, 300 );

								return {
									suggestion_type: 'alt_text',
									image_url:
										entry?.block?.attributes?.url || '',
									surrounding_text: neighbours,
								};
							}

							return {
								suggestion_type: 'rewrite_paragraph',
								paragraph: getBlockPlainText( entry?.block ),
								issue:
									AI_REWRITE_ISSUE_BY_ISSUE[ rec.issue ] ||
									'',
							};
						};

						const getBefore = () =>
							suggestionType === 'alt_text'
								? getEntry()?.block?.attributes?.alt || ''
								: getBlockPlainText( getEntry()?.block );

						const onApply = ( suggestion ) =>
							updateBlockAttributes(
								clientId,
								suggestionType === 'alt_text'
									? { alt: suggestion }
									: { content: suggestion }
							);

						ai = (
							<AiSuggest
								postId={ postId }
								getRequest={ getRequest }
								getBefore={ getBefore }
								onApply={ onApply }
							/>
						);
					}

					return (
						<BlockRecommendationItem
							key={ index }
							recommendation={ rec }
							clientId={ clientId }
							onSelect={ () => selectBlock( clientId ) }
							ai={ ai }
						/>
					);
				} ) }
			</PanelBody>

			<SerpCompetitorsPanel postId={ postId } />

			<CtrTestPanel postId={ postId } />

			<LinkSuggestPanel postId={ postId } />

			<PanelBody
				title={ __( 'Google search snippet', 'abds-seo' ) }
				initialOpen={ false }
			>
				<TextControl
					label={ __( 'SEO title', 'abds-seo' ) }
					value={ seoTitle }
					onChange={ ( value ) =>
						updateMeta( '_abds_seo_title', value )
					}
					help={ <CharCount value={ seoTitle } max={ TITLE_MAX } /> }
				/>
				<TextareaControl
					label={ __( 'Meta description', 'abds-seo' ) }
					value={ seoDescription }
					onChange={ ( value ) =>
						updateMeta( '_abds_seo_description', value )
					}
					help={
						<CharCount
							value={ seoDescription }
							max={ DESCRIPTION_MAX }
						/>
					}
				/>
				<AiSuggest
					postId={ postId }
					getRequest={ () => ( {
						suggestion_type: 'meta_description',
					} ) }
					getBefore={ () => seoDescription }
					onApply={ ( suggestion ) =>
						updateMeta( '_abds_seo_description', suggestion )
					}
				/>
				<SnippetPreview
					title={ seoTitle }
					description={ seoDescription }
					url={ permalink }
				/>
			</PanelBody>

			<PanelBody
				title={ __( 'Change history', 'abds-seo' ) }
				initialOpen={ false }
			>
				{ changesLog.length === 0 && (
					<p>{ __( 'The change history is empty.', 'abds-seo' ) }</p>
				) }
				{ changesLog.map( ( entry ) => (
					<ChangesLogEntry
						key={ entry.id }
						entry={ entry }
						onUndo={ handleUndo }
					/>
				) ) }
			</PanelBody>
		</>
	);
}
