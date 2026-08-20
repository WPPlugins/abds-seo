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
import {
	SNIPPET_TITLE_MAX_WIDTH_PX,
	SNIPPET_DESCRIPTION_MAX_WIDTH_PX,
	truncateToPixelWidth,
} from './snippet-width';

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
 * @param {Object}      props           Props.
 * @param {string}      props.title     Panel title.
 * @param {JSX.Element} props.children  Short benefit line.
 * @param {string}      props.tier      Minimum tier that unlocks this panel.
 * @param {string}      props.feature   Feature key, for the CTA's utm_content.
 * @return {JSX.Element} The teaser panel.
 */
function ProTeaser( { title, children, tier, feature } ) {
	return (
		<PanelBody title={ title } initialOpen={ false }>
			<p className="abds-seo-pro-teaser">
				{ children }
				{ ' ' }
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
		( entry ) =>
			entry.name === type &&
			entry.path.length === path.length &&
			entry.path.every( ( value, i ) => value === path[ i ] )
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

function CharCount( { value, max } ) {
	const length = ( value || '' ).length;
	const over = length > max;

	return (
		<span className={ 'abds-seo-char-count' + ( over ? ' is-over' : '' ) }>
			{ sprintf( '%1$d / %2$d', length, max ) }
		</span>
	);
}

/**
 * Fetches GET /content-analysis/{post_id} (content_score, recommendations,
 * block_recommendations, prepublish_threshold) and re-fetches whenever the
 * focus keyword changes. Shared between the main sidebar and
 * PrePublishWarning (see below) — both need the same data for the same
 * postId/focusKeyword pair, so this is one hook rather than two copies of
 * the same effect.
 *
 * @param {?number} postId       Current post ID.
 * @param {string}  focusKeyword Current focus keyword.
 * @return {{analysis: ?Object, isLoading: boolean}} Fetched analysis (null until loaded) and loading state.
 */
function useContentAnalysis( postId, focusKeyword ) {
	const [ analysis, setAnalysis ] = useState( null );
	const [ isLoading, setIsLoading ] = useState( false );

	useEffect( () => {
		if ( ! postId || ! focusKeyword ) {
			setAnalysis( null );
			return;
		}

		const controller = new AbortController();
		setIsLoading( true );

		apiFetch( {
			path: `/abds-seo/v1/content-analysis/${ postId }?keyword=${ encodeURIComponent(
				focusKeyword
			) }`,
			signal: controller.signal,
		} )
			.then( ( result ) => setAnalysis( result ) )
			.catch( () => {} )
			.finally( () => setIsLoading( false ) );

		return () => controller.abort();
		// Re-run when the keyword changes; content changes are covered by a manual "Оновити аналіз" action in a later phase.
	}, [ postId, focusKeyword ] );

	return { analysis, isLoading };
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
	const focusKeyword = meta?._abds_seo_focus_keyword || '';
	const { analysis } = useContentAnalysis( postId, focusKeyword );

	if (
		! analysis ||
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
	const AiSuggest = Pro.AiSuggest || NoopSection;
	const SerpCompetitorsPanel = Pro.SerpCompetitorsPanel || SerpTeaser;
	const CtrTestPanel = Pro.CtrTestPanel || CtrTeaser;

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

	const focusKeyword = meta?._abds_seo_focus_keyword || '';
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

	const { analysis, isLoading } = useContentAnalysis( postId, focusKeyword );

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
			<PanelBody
				title={ __( 'Focus keyword', 'abds-seo' ) }
				initialOpen={ true }
			>
				<PanelRow>
					<TextControl
						label={ __( 'Keyword', 'abds-seo' ) }
						value={ focusKeyword }
						onChange={ ( value ) =>
							updateMeta( '_abds_seo_focus_keyword', value )
						}
					/>
				</PanelRow>
				<KeywordMetrics
					postId={ postId }
					keyword={ focusKeyword }
					onSelect={ ( value ) =>
						updateMeta( '_abds_seo_focus_keyword', value )
					}
				/>
				{ isLoading && <Spinner /> }
				{ analysis && (
					<>
						<PanelRow>
							<strong>
								{ __( 'Content SEO score:', 'abds-seo' ) }
							</strong>
							&nbsp;{ analysis.content_score }
						</PanelRow>
						<PanelRow>
							{ __( 'Keyword density:', 'abds-seo' ) }
							&nbsp;{ analysis.keyword_density }%
						</PanelRow>
						{ analysis.recommendations?.map( ( rec, index ) => (
							<Notice
								key={ index }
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
						{ analysis.recommendations?.length === 0 && (
							<Notice status="success" isDismissible={ false }>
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
