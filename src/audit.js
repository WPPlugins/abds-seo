/**
 * R3 (Audit 2.0) "Site Audit" screen: starts a full-site audit run and shows
 * its live progress, then a severity summary and grouped issue list —
 * mockup Screen 3 ("Аудит як видимий процес"), its own dedicated entry
 * point (see ABDS_SEO_Admin::enqueue_assets()'s audit_page_hook-gated
 * enqueue, same reasoning as search-appearance.js/indexing.js).
 *
 * Deliberately shows REAL progress ("N of M pages checked", from the
 * backend's own urls_completed/urls_total), not the mockup's simulated
 * per-check-name cycle (AUDIT_CHECKS in mockup-b-wow.html) — Action
 * Scheduler batches don't report which specific check is running at any
 * instant, and fabricating that text would be exactly the kind of theater
 * this whole screen exists to replace with something real.
 */

import {
	createRoot,
	useCallback,
	useEffect,
	useRef,
	useState,
} from '@wordpress/element';
import { Notice, Spinner } from '@wordpress/components';
import { __, _n, sprintf } from '@wordpress/i18n';
import apiFetch from '@wordpress/api-fetch';
import { BentoCard } from './shared/bento-card';
import { SaveButton } from './shared/save-button';

/**
 * D1 (coordinator-confirmed 28Aug26): audit_issues.severity is a 5-level
 * value (critical/high/medium/low/notice), but the summary tiles stay the
 * mockup's 3-tile shape — this collapses one to the other for the tiles
 * only. The real 5-level value is never lost: IssueList shows it as its own
 * badge per card (D1's own explicit addition), this map is purely a display
 * grouping, not a data transformation.
 */
const SEVERITY_TILE_GROUP = {
	critical: 'critical',
	high: 'warning',
	medium: 'warning',
	low: 'info',
	notice: 'info',
};

const SEVERITY_BADGE_LABELS = {
	critical: __( 'Critical', 'abds-seo' ),
	high: __( 'High', 'abds-seo' ),
	medium: __( 'Medium', 'abds-seo' ),
	low: __( 'Low', 'abds-seo' ),
	notice: __( 'Notice', 'abds-seo' ),
};

const SEVERITY_GROUP_ORDER = [ 'critical', 'warning', 'info' ];

const SEVERITY_GROUP_LABELS = {
	critical: __( 'Critical', 'abds-seo' ),
	warning: __( 'Warnings', 'abds-seo' ),
	info: __( 'Informational', 'abds-seo' ),
};

/**
 * UI/UX review P2.12: buckets a list into its up-to-3 SEVERITY_TILE_GROUP
 * groups, in a fixed critical/warning/info order, dropping empty groups.
 * Returns groups.length <= 1 whenever the list is already effectively one
 * level -- genuinely, or because a severity-tile filter already narrowed it
 * to one group -- which callers use to skip the subheading entirely rather
 * than heading a single, already-obvious group.
 *
 * @param {Array}    items   Items to group.
 * @param {Function} groupOf Returns one item's SEVERITY_TILE_GROUP key.
 * @return {Array<{key:string,label:string,items:Array}>} Non-empty groups, in order.
 */
function groupBySeverity( items, groupOf ) {
	const buckets = { critical: [], warning: [], info: [] };
	items.forEach( ( item ) => {
		buckets[ groupOf( item ) || 'info' ].push( item );
	} );
	return SEVERITY_GROUP_ORDER.filter(
		( key ) => buckets[ key ].length > 0
	).map( ( key ) => ( {
		key,
		label: SEVERITY_GROUP_LABELS[ key ],
		items: buckets[ key ],
	} ) );
}

const POLL_INTERVAL_MS = 2000;

/**
 * How long a run may sit with zero progress before the screen says so out
 * loud. Real found bug (28Aug26, owner-reported): on some hosting setups —
 * confirmed on this project's own wp-env dev stand, where WP-Cron/Action
 * Scheduler's loopback self-request can't reach the site's own mapped port
 * — a run can sit queued indefinitely with no visible sign anything is
 * wrong. "Видимий процес" has to stay honest when it's slow too, not just
 * silent — this doesn't try to force the queue forward (that risk lives
 * server-side, not here), it just stops pretending nothing might be wrong.
 */
const STALL_THRESHOLD_MS = 45000;

/**
 * Whether a run status has reached a terminal state — polling stops here.
 *
 * @param {?Object} status Run status, or null if not started yet.
 * @return {boolean} True once the run is completed or failed.
 */
function isTerminal( status ) {
	return (
		! status || 'completed' === status.status || 'failed' === status.status
	);
}

/**
 * Polls GET /audit/runs/{id} every POLL_INTERVAL_MS while the tab is visible
 * (D4, coordinator requirement 28Aug26) — pauses on
 * document.visibilityState !== 'visible' rather than continuing in the
 * background, resumes on regaining visibility, and stops for good once the
 * run reaches a terminal status. No timer survives past that point or past
 * this component unmounting.
 *
 * @param {?number} runId         Run ID to poll, or null before a run has started.
 * @param {?Object} initialStatus The status object returned by the POST that started the run.
 * @return {?Object} The latest known status.
 */
function useAuditPoll( runId, initialStatus ) {
	const [ status, setStatus ] = useState( initialStatus );
	const statusRef = useRef( initialStatus );
	const intervalRef = useRef( null );

	useEffect( () => {
		statusRef.current = status;
	}, [ status ] );

	// initialStatus only matters as a value the very first time a given
	// runId shows up — useState()'s own initial-value argument is ignored
	// on every re-render after mount, so without this the hook would stay
	// stuck on its original (null, before any run existed) status forever
	// once the caller starts a real run and passes a fresh initialStatus in.
	// Written to statusRef synchronously (not just via setStatus, which is
	// async) so the polling effect below — which runs in the same commit,
	// right after this one — sees the fresh value immediately instead of
	// reading a one-render-stale ref and wrongly concluding there's nothing
	// to poll yet.
	useEffect( () => {
		if ( runId && initialStatus ) {
			statusRef.current = initialStatus;
			setStatus( initialStatus );
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [ runId ] );

	useEffect( () => {
		if ( ! runId ) {
			return undefined;
		}

		const tick = () => {
			apiFetch( { path: `/abds-seo/v1/audit/runs/${ runId }` } )
				.then( ( data ) => {
					setStatus( data );
					if ( isTerminal( data ) ) {
						stop();
					}
				} )
				.catch( () => {} );
		};

		const start = () => {
			if ( intervalRef.current || isTerminal( statusRef.current ) ) {
				return;
			}
			tick();
			intervalRef.current = setInterval( tick, POLL_INTERVAL_MS );
		};

		const stop = () => {
			if ( intervalRef.current ) {
				clearInterval( intervalRef.current );
				intervalRef.current = null;
			}
		};

		if ( 'visible' === document.visibilityState ) {
			start();
		}

		const onVisibilityChange = () => {
			if ( 'visible' === document.visibilityState ) {
				start();
			} else {
				stop();
			}
		};
		document.addEventListener( 'visibilitychange', onVisibilityChange );

		return () => {
			stop();
			document.removeEventListener(
				'visibilitychange',
				onVisibilityChange
			);
		};
	}, [ runId ] );

	return status;
}

/**
 * Fetches GET /audit/runs/{id}/issues once a run reaches a terminal status.
 *
 * @param {?number} runId   Run ID.
 * @param {boolean} enabled Whether the run has finished and issues should be fetched.
 * @return {?Array} The issues, or null before they've loaded.
 */
function useAuditIssues( runId, enabled ) {
	const [ issues, setIssues ] = useState( null );

	useEffect( () => {
		if ( ! enabled || ! runId ) {
			return;
		}
		apiFetch( { path: `/abds-seo/v1/audit/runs/${ runId }/issues` } )
			.then( setIssues )
			.catch( () => setIssues( [] ) );
	}, [ runId, enabled ] );

	return issues;
}

/**
 * Same three bands ABDS_SEO_Content_Analyzer::categorize_score() /
 * src/sidebar.js's own scoreBand() use (good >= 80, ok >= 60, else poor) --
 * duplicated rather than imported, same reason sidebar.js's own docblock
 * gives for not sharing this with PHP: audit.js is a separate webpack
 * entry, no shared module between the two JS bundles either.
 *
 * @param {number} score 0-100 average audit score.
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
 * UI/UX review P1.2: the average score is the single number a site owner
 * actually acts on, so it leads -- large, colour-banded -- next to the
 * plain "pages checked" count. Previously buried as small print inside the
 * intro card while the tiles below it looked like the headline instead.
 *
 * @param {Object} props       Props.
 * @param {number} props.score 0-100 average score.
 * @param {number} props.pages Pages checked.
 * @return {JSX.Element} The headline.
 */
function ScoreHeadline( { score, pages } ) {
	const rounded = Math.round( score || 0 );
	return (
		<div className="abds-seo-audit-score-headline">
			<div
				className={ `abds-seo-audit-score-headline__n abds-seo-audit-score-headline__n--${ scoreBand(
					rounded
				) }` }
			>
				{ rounded }
			</div>
			<div className="abds-seo-audit-score-headline__meta">
				{ sprintf(
					/* translators: %d: number of pages checked. */
					__( 'Pages checked: %d', 'abds-seo' ),
					pages
				) }
			</div>
		</div>
	);
}

/**
 * UI/UX review P1.3/P1.4: the 3 severity tiles are now filter buttons, not
 * just a static summary -- clicking one shows only that group's issues
 * (both views), clicking the same one again clears the filter.
 * P1.4: labelled explicitly as issue counts (a page with 2 problems counts
 * twice here), since "81" alone next to 3 unlabelled tiles reads as
 * ambiguous between "issues" and "pages".
 *
 * @param {Object}   props          Props.
 * @param {Array}    props.issues   Grouped issues from GET /audit/runs/{id}/issues.
 * @param {?string}  props.selected Currently-selected tile key, or null.
 * @param {Function} props.onSelect Called with a tile key (or null to clear) when a tile is clicked.
 * @return {JSX.Element} The tiles.
 */
function SeveritySummary( { issues, selected, onSelect } ) {
	const counts = { critical: 0, warning: 0, info: 0 };
	issues.forEach( ( issue ) => {
		const group = SEVERITY_TILE_GROUP[ issue.severity ] || 'info';
		counts[ group ] += issue.affected_count;
	} );

	const tiles = [
		{ key: 'critical', label: __( 'Critical', 'abds-seo' ) },
		{ key: 'warning', label: __( 'Warnings', 'abds-seo' ) },
		{ key: 'info', label: __( 'Informational', 'abds-seo' ) },
	];

	return (
		<>
			<div
				className="abds-seo-severity-summary"
				role="group"
				aria-label={ __( 'Filter by severity', 'abds-seo' ) }
			>
				{ tiles.map( ( tile ) => (
					<button
						type="button"
						key={ tile.key }
						className={ `abds-seo-sev-tile abds-seo-sev-tile--${
							tile.key
						}${
							selected === tile.key
								? ' abds-seo-sev-tile--selected'
								: ''
						}` }
						aria-pressed={ selected === tile.key }
						onClick={ () =>
							onSelect( selected === tile.key ? null : tile.key )
						}
					>
						<div className="abds-seo-sev-tile__n">
							{ counts[ tile.key ] }
						</div>
						<div className="abds-seo-sev-tile__lbl">
							{ tile.label }
						</div>
					</button>
				) ) }
			</div>
			<p className="abds-seo-severity-summary__hint">
				{ __(
					'Counts issues found, not pages — a page with two problems counts twice. Click a tile to filter the list below.',
					'abds-seo'
				) }
			</p>
		</>
	);
}

/**
 * M2 1.5: a piece of UI state (accordion expand set, view mode) persisted to
 * localStorage, same technique src/sidebar.js's own
 * useCelebrateEnteringGreen() already uses (try/catch around every access —
 * private browsing/quota must degrade to "just don't persist", never break
 * the screen).
 *
 * @param {string} key          localStorage key.
 * @param {*}      defaultValue Value to use when nothing is stored yet, or storage is unavailable.
 * @return {[*, Function]} [value, setValue] — setValue accepts a value or an updater function, same shape as useState.
 */
function useLocalStorageState( key, defaultValue ) {
	const [ value, setValue ] = useState( () => {
		try {
			const stored = window.localStorage.getItem( key );
			return null !== stored ? JSON.parse( stored ) : defaultValue;
		} catch ( e ) {
			return defaultValue;
		}
	} );

	const setPersisted = useCallback(
		( next ) => {
			setValue( ( prev ) => {
				const resolved =
					'function' === typeof next ? next( prev ) : next;
				try {
					window.localStorage.setItem(
						key,
						JSON.stringify( resolved )
					);
				} catch ( e ) {
					// Storage unavailable — the screen still works, it just
					// won't remember this across reloads.
				}
				return resolved;
			} );
		},
		[ key ]
	);

	return [ value, setPersisted ];
}

/**
 * M2 1.3: builds the "Go to settings" URL for a 'settings:<anchor>'
 * fix_location — abdsSeoAudit.settingsUrl is localized by
 * ABDS_SEO_Admin::enqueue_assets() (admin_url() for the Settings screen).
 *
 * @param {string} fixLocation Issue's fix_location, e.g. 'settings:abds-seo-settings-general'.
 * @return {string} Full URL with the section anchor, or '' if this isn't a settings location.
 */
function settingsUrlFor( fixLocation ) {
	if ( ! fixLocation || ! fixLocation.startsWith( 'settings:' ) ) {
		return '';
	}
	const base = window.abdsSeoAudit ? window.abdsSeoAudit.settingsUrl : '';
	if ( ! base ) {
		return '';
	}
	return base + '#' + fixLocation.slice( 'settings:'.length );
}

/**
 * M2 1.2/1.3: fetches the paginated affected-page list for one issue_key,
 * only once the card is actually expanded (accordion cards the user never
 * opens never cost a request).
 *
 * @param {?number} runId    Finished audit run ID.
 * @param {string}  issueKey issue_key to fetch pages for.
 * @param {boolean} enabled  Whether the owning card is expanded.
 * @param {number}  page     1-based page number.
 * @param {number}  perPage  Rows per page (P1.6: defaults to a bounded page size, "Show all" bumps this instead of paginating further).
 * @return {?Object} The paginated response ({items,total,page,per_page,total_pages}), or null while loading.
 */
function useIssueUrls( runId, issueKey, enabled, page, perPage ) {
	const [ result, setResult ] = useState( null );

	useEffect( () => {
		if ( ! enabled || ! runId ) {
			return;
		}
		setResult( null );
		apiFetch( {
			path: `/abds-seo/v1/audit/runs/${ runId }/issues/${ issueKey }/urls?page=${ page }&per_page=${ perPage }`,
		} )
			.then( setResult )
			.catch( () =>
				setResult( {
					items: [],
					total: 0,
					page: 1,
					per_page: 20,
					total_pages: 0,
				} )
			);
	}, [ runId, issueKey, enabled, page, perPage ] );

	return result;
}

/**
 * M2 1.4: fetches every URL the run checked, optionally with each page's own
 * issues embedded — the "By pages" view's data source. Fetched once when
 * that view is first shown, not per card (unlike useIssueUrls, which is
 * deliberately per-card/lazy — here the whole list is needed just to
 * render the collapsed rows in the first place).
 *
 * @param {?number} runId   Finished audit run ID.
 * @param {boolean} enabled Whether the "By pages" view is currently active.
 * @return {?Array} The page list, or null while loading.
 */
function useRunUrls( runId, enabled ) {
	const [ pages, setPages ] = useState( null );

	useEffect( () => {
		if ( ! enabled || ! runId ) {
			return;
		}
		apiFetch( {
			path: `/abds-seo/v1/audit/runs/${ runId }/urls?with_issues=1`,
		} )
			.then( setPages )
			.catch( () => setPages( [] ) );
	}, [ runId, enabled ] );

	return pages;
}

/**
 * UI/UX review P2.13: a same-tab-vs-new-tab action rendered as a real
 * button-styled link, not bare text -- an icon (WP core's own dashicons,
 * already loaded on every admin screen, so this adds no new icon asset)
 * both signals what the action does and, since every use here opens in a
 * new tab, doubles as the "this leaves the current page" indicator the
 * review asked for explicitly, on top of rel="noopener noreferrer" already
 * being correct.
 *
 * @param {Object} props       Props.
 * @param {string} props.href  Link target.
 * @param {string} props.icon  Dashicon name suffix, e.g. 'edit' for dashicons-edit.
 * @param {string} props.label Visible label.
 * @return {JSX.Element} The link.
 */
function ActionLink( { href, icon, label } ) {
	return (
		<a
			href={ href }
			target="_blank"
			rel="noopener noreferrer"
			className="abds-seo-action-link"
		>
			<span
				className={ `dashicons dashicons-${ icon }` }
				aria-hidden="true"
			/>
			{ label }
		</a>
	);
}

/**
 * One affected-page row inside an expanded issue card (1.3): title/URL, and
 * an action driven by the issue's OWN fix_location — 'post' gets a real
 * per-page Edit/Open pair (the fix genuinely happens on this exact page);
 * every other fix_location shows no per-row action, since editing isn't a
 * per-page action for those (schema-invalid-localbusiness's fields live in
 * settings, not on this post) — the ONE relevant action for those cases is
 * rendered once, above the list, by IssueAccordionCard itself.
 *
 * @param {Object} props             Props.
 * @param {Object} props.page        One item from GET .../issues/{key}/urls.
 * @param {string} props.fixLocation This issue's fix_location.
 * @return {JSX.Element} The row.
 */
function AffectedPageRow( { page, fixLocation } ) {
	return (
		<li className="abds-seo-affected-page">
			<span className="abds-seo-affected-page__text">
				<span className="abds-seo-affected-page__title">
					{ page.title || page.url }
				</span>
				{ page.message && (
					<span className="abds-seo-affected-page__message">
						{ page.message }
					</span>
				) }
			</span>
			{ 'post' === fixLocation && page.edit_url && (
				<span className="abds-seo-affected-page__actions">
					<ActionLink
						href={ page.edit_url }
						icon="edit"
						label={ __( 'Edit', 'abds-seo' ) }
					/>
					<ActionLink
						href={ page.url }
						icon="external"
						label={ __( 'Open page', 'abds-seo' ) }
					/>
				</span>
			) }
		</li>
	);
}

/**
 * UI/UX review P1.6: the default page size for an expanded card's affected-
 * page list -- a problem on 32 pages must not dump a 32-row sheet inside
 * one accordion card. "Show all" bumps the request to SHOW_ALL_PER_PAGE
 * instead of paginating further -- matches
 * ABDS_SEO_Audit_Scheduler::MAX_PER_PAGE exactly (the server clamps to it
 * regardless), so "Show all (N)" only ever promises what a single request
 * can actually deliver; a real issue affecting more than 100 pages still
 * paginates past that point rather than silently truncating under a
 * "show all" label that would then be inaccurate.
 */
const DEFAULT_AFFECTED_PAGES_PER_PAGE = 10;
const SHOW_ALL_PER_PAGE = 100;

/**
 * Simple prev/next pager for an expanded issue card's affected-page list,
 * plus a "Show all (N)" escape hatch (P1.6) when there's more than one page
 * of results.
 *
 * @param {Object}   props            Props.
 * @param {number}   props.page       Current 1-based page.
 * @param {number}   props.totalPages Total pages.
 * @param {number}   props.total      Total affected pages (for the "Show all (N)" label).
 * @param {Function} props.onChange   Called with the new page number.
 * @param {Function} props.onShowAll  Called when "Show all" is clicked.
 * @return {?JSX.Element} Null when there's only one page.
 */
function SimplePager( { page, totalPages, total, onChange, onShowAll } ) {
	if ( totalPages <= 1 ) {
		return null;
	}
	return (
		<div className="abds-seo-simple-pager">
			<button
				type="button"
				disabled={ page <= 1 }
				onClick={ () => onChange( page - 1 ) }
			>
				{ __( 'Previous', 'abds-seo' ) }
			</button>
			<span>
				{ sprintf(
					/* translators: 1: current page, 2: total pages. */
					__( '%1$d of %2$d', 'abds-seo' ),
					page,
					totalPages
				) }
			</span>
			<button
				type="button"
				disabled={ page >= totalPages }
				onClick={ () => onChange( page + 1 ) }
			>
				{ __( 'Next', 'abds-seo' ) }
			</button>
			<button
				type="button"
				className="abds-seo-simple-pager__show-all"
				onClick={ onShowAll }
			>
				{ sprintf(
					/* translators: %d: total number of affected pages. */
					__( 'Show all (%d)', 'abds-seo' ),
					total
				) }
			</button>
		</div>
	);
}

/**
 * One accordion card in the "By issues" view (M2 1.3): collapsed shows the
 * same badge/message/count row IssueList always showed; expanded adds why/
 * how_to_fix from the issue's own ABDS_SEO_Issue_Catalog entry (already
 * embedded by GET /audit/runs/{id}/issues, M2 1.2 — no separate catalog
 * fetch) plus the paginated affected-page list.
 *
 * @param {Object}   props          Props.
 * @param {?number}  props.runId    Finished audit run ID.
 * @param {Object}   props.issue    One grouped issue row (catalog fields included).
 * @param {boolean}  props.expanded Whether this card is open.
 * @param {Function} props.onToggle Called with this issue's issue_key to flip expanded state.
 * @return {JSX.Element} The card.
 */
function IssueAccordionCard( { runId, issue, expanded, onToggle } ) {
	const [ urlsPage, setUrlsPage ] = useState( 1 );
	const [ perPage, setPerPage ] = useState( DEFAULT_AFFECTED_PAGES_PER_PAGE );
	// UI/UX review P1.7: fetch_failed is an environment problem (the site
	// couldn't be reached), not a per-page content problem -- when it's
	// expanded, skip the normal per-page list/pagination machinery entirely
	// and never issue the /urls request for it at all.
	const isFetchFailed = 'fetch_failed' === issue.issue_key;
	const result = useIssueUrls(
		runId,
		issue.issue_key,
		expanded && ! isFetchFailed,
		urlsPage,
		perPage
	);
	const settingsUrl = settingsUrlFor( issue.fix_location );

	const showAll = useCallback( () => {
		setPerPage( SHOW_ALL_PER_PAGE );
		setUrlsPage( 1 );
	}, [] );

	return (
		<div
			className={ `abds-seo-issue-card abds-seo-issue-card--${
				SEVERITY_TILE_GROUP[ issue.severity ] || 'info'
			}` }
		>
			<div className="abds-seo-issue-card__stripe" aria-hidden="true" />
			<button
				type="button"
				className="abds-seo-issue-card__header"
				aria-expanded={ expanded }
				onClick={ () => onToggle( issue.issue_key ) }
			>
				<div className="abds-seo-issue-card__body">
					<h3 title={ issue.title }>{ issue.title }</h3>
				</div>
				<div className="abds-seo-issue-card__count">
					{ sprintf(
						/* translators: %d: number of affected pages. */
						_n(
							'%d page',
							'%d pages',
							issue.affected_count,
							'abds-seo'
						),
						issue.affected_count
					) }
				</div>
				<span
					className="abds-seo-issue-card__chevron"
					aria-hidden="true"
				/>
			</button>

			{ expanded && (
				<div className="abds-seo-issue-card__panel">
					{ /* UI/UX review P2.12: the collapsed row's own badge
					   was removed (the stripe + any group subheading now
					   carry severity); the exact 5-level value stays
					   available here rather than being lost entirely. */ }
					<span
						className={ `abds-seo-severity-badge abds-seo-severity-badge--${ issue.severity }` }
					>
						{ SEVERITY_BADGE_LABELS[ issue.severity ] ||
							issue.severity }
					</span>
					{ issue.why && (
						<p className="abds-seo-issue-card__why">
							{ issue.why }
						</p>
					) }
					{ issue.how_to_fix && (
						<p className="abds-seo-issue-card__how">
							<strong>{ __( 'How to fix:', 'abds-seo' ) }</strong>{ ' ' }
							{ issue.how_to_fix }
						</p>
					) }
					{ settingsUrl && (
						<p>
							<a
								href={ settingsUrl }
								target="_blank"
								rel="noopener noreferrer"
								className="abds-seo-issue-card__settings-link"
							>
								{ __( 'Go to settings', 'abds-seo' ) }
							</a>
						</p>
					) }

					{ isFetchFailed && (
						<p className="abds-seo-issue-card__environment-notice">
							{ sprintf(
								/* translators: %d: number of pages that failed to load. */
								_n(
									'Could not load %d page to check its rendered content — this is one environment issue, not several separate content problems. Most often it means your hosting blocks the site from reaching itself.',
									'Could not load %d pages to check their rendered content — this is one environment issue, not several separate content problems. Most often it means your hosting blocks the site from reaching itself.',
									issue.affected_count,
									'abds-seo'
								),
								issue.affected_count
							) }
						</p>
					) }

					{ ! isFetchFailed && null === result && <Spinner /> }
					{ ! isFetchFailed &&
						null !== result &&
						0 === result.items.length && (
							<p className="abds-seo-bento-card__desc">
								{ __( 'No pages to show.', 'abds-seo' ) }
							</p>
						) }
					{ ! isFetchFailed &&
						null !== result &&
						result.items.length > 0 && (
							<>
								<ul className="abds-seo-affected-pages">
									{ result.items.map( ( page ) => (
										<AffectedPageRow
											key={ page.object_id + page.url }
											page={ page }
											fixLocation={ issue.fix_location }
										/>
									) ) }
								</ul>
								<SimplePager
									page={ result.page }
									totalPages={ result.total_pages }
									total={ result.total }
									onChange={ setUrlsPage }
									onShowAll={ showAll }
								/>
							</>
						) }
				</div>
			) }
		</div>
	);
}

/**
 * UI/UX review P2.16: a genuinely clean audit (zero issues, no filter
 * involved) is a real success worth a distinct treatment, not the same
 * plain paragraph a filtered-down-to-nothing view uses. Reuses the same
 * good/success tokens ScoreHeadline's own "good" band already draws from —
 * no new colour introduced, so design-tokens.test.js's AA coverage already
 * applies here too.
 *
 * @return {JSX.Element} The celebration panel.
 */
function NoIssuesCelebration() {
	return (
		<div className="abds-seo-no-issues-celebration">
			<span className="dashicons dashicons-yes-alt" aria-hidden="true" />
			<div>
				<p className="abds-seo-no-issues-celebration__title">
					{ __( 'No issues found', 'abds-seo' ) }
				</p>
				<p className="abds-seo-no-issues-celebration__desc">
					{ __(
						'Every checked page passed every check in this audit.',
						'abds-seo'
					) }
				</p>
			</div>
		</div>
	);
}

/**
 * The "By issues" view (M2 1.3): accordion cards, one per distinct
 * issue_key, grouped under a severity subheading (P2.12) whenever more
 * than one severity group is actually present -- a list already narrowed
 * to one group (by a tile filter, or because every issue really is one
 * level) gets no subheading, since there would be nothing to distinguish
 * it from. Expand state persists per 1.5.
 *
 * @param {Object}   props              Props.
 * @param {?number}  props.runId        Finished audit run ID.
 * @param {Array}    props.issues       Grouped issues from GET /audit/runs/{id}/issues, already severity-filtered by the caller.
 * @param {string[]} props.expandedKeys Currently-expanded issue_keys.
 * @param {Function} props.onToggle     Called with an issue_key to flip its expanded state.
 * @param {boolean}  props.hasFilter    Whether a severity filter is active (P1.3) -- changes the empty-state message.
 * @return {JSX.Element} The list.
 */
function IssueAccordionList( {
	runId,
	issues,
	expandedKeys,
	onToggle,
	hasFilter,
} ) {
	if ( 0 === issues.length ) {
		if ( ! hasFilter ) {
			return <NoIssuesCelebration />;
		}
		return (
			<p className="abds-seo-bento-card__desc">
				{ __(
					'No issues at this severity — try a different tile or clear the filter.',
					'abds-seo'
				) }
			</p>
		);
	}

	const groups = groupBySeverity(
		issues,
		( issue ) => SEVERITY_TILE_GROUP[ issue.severity ] || 'info'
	);
	const showSubheadings = groups.length > 1;

	const card = ( issue ) => (
		<IssueAccordionCard
			key={ issue.issue_key }
			runId={ runId }
			issue={ issue }
			expanded={ expandedKeys.includes( issue.issue_key ) }
			onToggle={ onToggle }
		/>
	);

	if ( ! showSubheadings ) {
		return (
			<div className="abds-seo-issue-list">{ issues.map( card ) }</div>
		);
	}

	return (
		<>
			{ groups.map( ( group ) => (
				<div key={ group.key } className="abds-seo-severity-group">
					<h4 className="abds-seo-severity-group__heading">
						{ group.label }
					</h4>
					<div className="abds-seo-issue-list">
						{ group.items.map( card ) }
					</div>
				</div>
			) ) }
		</>
	);
}

/**
 * One issue row inside an expanded page card (1.4 "By pages" view) — same
 * catalog text as the "By issues" view, but no per-row Edit/Open action:
 * editing is a per-PAGE action here (PageAccordionCard's own Edit/Open,
 * once), not per-issue.
 *
 * UI/UX review P1.9: the row itself is now a small accordion (own local
 * expand state, not persisted — a page card that's itself collapsed again
 * resets its issues closed too, which is the expected "start clean" state)
 * — a page with 7 issues no longer dumps 7 how_to_fix paragraphs in a row;
 * one line per issue until clicked, same "collapsed by default" discipline
 * the "By issues" cards already follow.
 *
 * @param {Object} props       Props.
 * @param {Object} props.issue One issue for this page (catalog fields included).
 * @return {JSX.Element} The row.
 */
function PageIssueRow( { issue } ) {
	const [ expanded, setExpanded ] = useState( false );
	const settingsUrl = settingsUrlFor( issue.fix_location );

	return (
		<li className="abds-seo-page-issue">
			<button
				type="button"
				className="abds-seo-page-issue__header"
				aria-expanded={ expanded }
				onClick={ () => setExpanded( ( v ) => ! v ) }
			>
				<span
					className={ `abds-seo-severity-badge abds-seo-severity-badge--${ issue.severity }` }
				>
					{ SEVERITY_BADGE_LABELS[ issue.severity ] ||
						issue.severity }
				</span>
				<span className="abds-seo-page-issue__message">
					{ issue.message }
				</span>
				<span
					className="abds-seo-issue-card__chevron"
					aria-hidden="true"
				/>
			</button>
			{ expanded && (
				<div className="abds-seo-page-issue__panel">
					{ issue.how_to_fix && (
						<p className="abds-seo-page-issue__how">
							{ issue.how_to_fix }
						</p>
					) }
					{ settingsUrl && (
						<a
							href={ settingsUrl }
							target="_blank"
							rel="noopener noreferrer"
						>
							{ __( 'Go to settings', 'abds-seo' ) }
						</a>
					) }
				</div>
			) }
		</li>
	);
}

/**
 * The most severe level among a page's own issues, 'notice' when it has
 * none -- shared by PageAccordionCard's own stripe colour and P2.12's
 * by-severity grouping of the "By pages" list, so both agree on what one
 * page's "worst" severity is.
 *
 * @param {Object} page One page from GET .../urls?with_issues=1.
 * @return {string} A 5-level severity key.
 */
function pageWorstSeverity( page ) {
	return page.issues.reduce( ( worst, issue ) => {
		const order = [ 'critical', 'high', 'medium', 'low', 'notice' ];
		return order.indexOf( issue.severity ) < order.indexOf( worst )
			? issue.severity
			: worst;
	}, 'notice' );
}

/**
 * One accordion card in the "By pages" view (M2 1.4): collapsed shows the
 * page title/URL and its issue count/worst severity; expanded lists every
 * issue this page has, each with the same how_to_fix text the "By issues"
 * view shows, plus one Edit/Open pair for the page itself.
 *
 * @param {Object}   props          Props.
 * @param {Object}   props.page     One page from GET .../urls?with_issues=1.
 * @param {boolean}  props.expanded Whether this card is open.
 * @param {Function} props.onToggle Called with this page's object_id to flip expanded state.
 * @return {JSX.Element} The card.
 */
function PageAccordionCard( { page, expanded, onToggle } ) {
	const worstSeverity = pageWorstSeverity( page );

	return (
		<div
			className={ `abds-seo-issue-card abds-seo-issue-card--${
				SEVERITY_TILE_GROUP[ worstSeverity ] || 'info'
			}` }
		>
			<div className="abds-seo-issue-card__stripe" aria-hidden="true" />
			<button
				type="button"
				className="abds-seo-issue-card__header"
				aria-expanded={ expanded }
				onClick={ () => onToggle( page.object_id ) }
			>
				<div className="abds-seo-issue-card__body">
					{ null !== page.score && (
						<span
							className={ `abds-seo-page-score abds-seo-page-score--${ scoreBand(
								page.score
							) }` }
						>
							{ Math.round( page.score ) }
						</span>
					) }
					<h3 title={ page.title || page.url }>
						{ page.title || page.url }
					</h3>
				</div>
				<div className="abds-seo-issue-card__count">
					{ sprintf(
						/* translators: %d: number of issues on this page. */
						_n(
							'%d issue',
							'%d issues',
							page.issues_count,
							'abds-seo'
						),
						page.issues_count
					) }
				</div>
				<span
					className="abds-seo-issue-card__chevron"
					aria-hidden="true"
				/>
			</button>

			{ expanded && (
				<div className="abds-seo-issue-card__panel">
					<p className="abds-seo-affected-page__actions">
						<ActionLink
							href={ page.edit_url }
							icon="edit"
							label={ __( 'Edit', 'abds-seo' ) }
						/>
						<ActionLink
							href={ page.url }
							icon="external"
							label={ __( 'Open page', 'abds-seo' ) }
						/>
					</p>
					<ul className="abds-seo-page-issues">
						{ page.issues.map( ( issue ) => (
							<PageIssueRow
								key={ issue.issue_key }
								issue={ issue }
							/>
						) ) }
					</ul>
				</div>
			) }
		</div>
	);
}

/**
 * The "By pages" view (M2 1.4): pages sorted worst-first (server-side, see
 * ABDS_SEO_Audit_Scheduler::get_run_urls()), accordion per page. Expand
 * state persists per 1.5.
 *
 * @param {Object}   props             Props.
 * @param {?Array}   props.pages       Pages from GET /audit/runs/{id}/urls?with_issues=1, already severity-filtered by the caller, or null while loading.
 * @param {number[]} props.expandedIds Currently-expanded object_ids.
 * @param {Function} props.onToggle    Called with an object_id to flip its expanded state.
 * @param {boolean}  props.hasFilter   Whether a severity filter is active (P1.3) -- changes the empty-state message.
 * @return {JSX.Element} The list.
 */
function PageAccordionList( { pages, expandedIds, onToggle, hasFilter } ) {
	if ( null === pages ) {
		return <Spinner />;
	}

	if ( 0 === pages.length ) {
		return (
			<p className="abds-seo-bento-card__desc">
				{ hasFilter
					? __(
							'No pages at this severity — try a different tile or clear the filter.',
							'abds-seo'
					  )
					: __( 'No pages to show.', 'abds-seo' ) }
			</p>
		);
	}

	const groups = groupBySeverity(
		pages,
		( page ) => SEVERITY_TILE_GROUP[ pageWorstSeverity( page ) ] || 'info'
	);
	const showSubheadings = groups.length > 1;

	const card = ( page ) => (
		<PageAccordionCard
			key={ page.object_id }
			page={ page }
			expanded={ expandedIds.includes( page.object_id ) }
			onToggle={ onToggle }
		/>
	);

	if ( ! showSubheadings ) {
		return <div className="abds-seo-issue-list">{ pages.map( card ) }</div>;
	}

	return (
		<>
			{ groups.map( ( group ) => (
				<div key={ group.key } className="abds-seo-severity-group">
					<h4 className="abds-seo-severity-group__heading">
						{ group.label }
					</h4>
					<div className="abds-seo-issue-list">
						{ group.items.map( card ) }
					</div>
				</div>
			) ) }
		</>
	);
}

/**
 * M2 1.4: the "By issues" / "By pages" toggle.
 *
 * @param {Object}   props          Props.
 * @param {string}   props.mode     'issues' or 'pages'.
 * @param {Function} props.onChange Called with the new mode.
 * @return {JSX.Element} The toggle.
 */
function ViewModeToggle( { mode, onChange } ) {
	return (
		<div
			className="abds-seo-view-mode-toggle"
			role="group"
			aria-label={ __( 'View', 'abds-seo' ) }
		>
			<button
				type="button"
				className={ 'issues' === mode ? 'is-active' : undefined }
				aria-pressed={ 'issues' === mode }
				onClick={ () => onChange( 'issues' ) }
			>
				{ __( 'By issues', 'abds-seo' ) }
			</button>
			<button
				type="button"
				className={ 'pages' === mode ? 'is-active' : undefined }
				aria-pressed={ 'pages' === mode }
				onClick={ () => onChange( 'pages' ) }
			>
				{ __( 'By pages', 'abds-seo' ) }
			</button>
		</div>
	);
}

/**
 * Milliseconds elapsed since `active` most recently became true — resets
 * the moment it goes false, ticks a re-render every 5s while true so a
 * caller comparing this against STALL_THRESHOLD_MS actually re-evaluates
 * over time instead of only at the render that flipped `active` on.
 *
 * @param {boolean} active Whether the thing being timed is currently happening.
 * @return {number} Milliseconds elapsed, 0 when not active.
 */
function useElapsedSince( active ) {
	const startRef = useRef( null );
	const [ , forceTick ] = useState( 0 );

	useEffect( () => {
		if ( ! active ) {
			startRef.current = null;
			return undefined;
		}
		if ( null === startRef.current ) {
			startRef.current = Date.now();
		}
		const interval = setInterval( () => forceTick( ( n ) => n + 1 ), 5000 );
		return () => clearInterval( interval );
	}, [ active ] );

	return active && startRef.current ? Date.now() - startRef.current : 0;
}

/**
 * The screen: idle (start button) -> running (live progress) -> completed
 * (severity summary + issue list).
 *
 * @return {JSX.Element} The screen.
 */
function AuditScreen() {
	const [ runId, setRunId ] = useState( null );
	const [ initialStatus, setInitialStatus ] = useState( null );
	const [ starting, setStarting ] = useState( false );
	const [ error, setError ] = useState( null );

	const status = useAuditPoll( runId, initialStatus );
	const done = isTerminal( status ) && null !== status;
	const issues = useAuditIssues( runId, done );

	// M2 1.4/1.5: which view is showing, and which cards are expanded in
	// each — persisted so returning to a finished run's results (same
	// session, same browser) doesn't collapse everything again.
	const [ viewMode, setViewMode ] = useLocalStorageState(
		'abds_seo_audit_view_mode',
		'issues'
	);
	const [ expandedIssueKeys, setExpandedIssueKeys ] = useLocalStorageState(
		'abds_seo_audit_expanded_issues',
		[]
	);
	const [ expandedPageIds, setExpandedPageIds ] = useLocalStorageState(
		'abds_seo_audit_expanded_pages',
		[]
	);

	const toggleIssue = useCallback(
		( issueKey ) => {
			setExpandedIssueKeys( ( prev ) =>
				prev.includes( issueKey )
					? prev.filter( ( k ) => k !== issueKey )
					: [ ...prev, issueKey ]
			);
		},
		[ setExpandedIssueKeys ]
	);

	const togglePage = useCallback(
		( objectId ) => {
			setExpandedPageIds( ( prev ) =>
				prev.includes( objectId )
					? prev.filter( ( id ) => id !== objectId )
					: [ ...prev, objectId ]
			);
		},
		[ setExpandedPageIds ]
	);

	const pages = useRunUrls( runId, done && 'pages' === viewMode );

	// UI/UX review P1.3: the severity tiles double as a filter -- selecting
	// one narrows both views to that tile's group (SEVERITY_TILE_GROUP),
	// clicking the same tile again clears it.
	const [ severityFilter, setSeverityFilter ] = useState( null );

	const filteredIssues =
		null === issues
			? issues
			: issues.filter(
					( issue ) =>
						! severityFilter ||
						( SEVERITY_TILE_GROUP[ issue.severity ] || 'info' ) ===
							severityFilter
			  );

	const filteredPages =
		null === pages || ! severityFilter
			? pages
			: pages
					.map( ( page ) => {
						const matching = page.issues.filter(
							( issue ) =>
								( SEVERITY_TILE_GROUP[ issue.severity ] ||
									'info' ) === severityFilter
						);
						return {
							...page,
							issues: matching,
							issues_count: matching.length,
						};
					} )
					.filter( ( page ) => page.issues.length > 0 );

	const startRun = useCallback( () => {
		setStarting( true );
		setError( null );
		apiFetch( { path: '/abds-seo/v1/audit/runs', method: 'POST' } )
			.then( ( data ) => {
				setInitialStatus( data );
				setRunId( data.id );
			} )
			.catch( ( err ) => {
				setError(
					err && err.message
						? err.message
						: __( 'Could not start the audit.', 'abds-seo' )
				);
			} )
			.finally( () => setStarting( false ) );
	}, [] );

	const checked = status ? status.urls_completed + status.urls_failed : 0;
	const total = status ? status.urls_total : 0;
	const progressPct = total > 0 ? Math.round( ( checked / total ) * 100 ) : 0;

	const running = Boolean( status ) && ! done;
	const elapsedSinceStart = useElapsedSince( running );
	// Gated on checked === 0, not just elapsed time: a run that's genuinely
	// working through many pages (checked > 0, just still going) is doing
	// exactly what it should and must never trip this — only a run that
	// hasn't moved AT ALL this long is a real stall worth mentioning.
	const stalled =
		running && checked === 0 && elapsedSinceStart > STALL_THRESHOLD_MS;

	return (
		<div className="abds-seo-bento">
			<BentoCard
				span="full"
				title={ __( 'Site Audit', 'abds-seo' ) }
				description={ __(
					'Runs every check against every published page and shows the results as they come in.',
					'abds-seo'
				) }
			>
				{ error && (
					<Notice
						status="error"
						isDismissible
						onRemove={ () => setError( null ) }
					>
						{ error }
					</Notice>
				) }

				{ ! status && (
					<SaveButton
						status={ starting ? 'saving' : 'idle' }
						onClick={ startRun }
						idleLabel={ __( 'Run audit', 'abds-seo' ) }
						savingLabel={ __( 'Starting…', 'abds-seo' ) }
						savedLabel={ __( 'Started', 'abds-seo' ) }
					/>
				) }

				{ status && ! done && (
					<div className="abds-seo-audit-progress">
						<div className="abds-seo-audit-progress-track">
							<div
								className="abds-seo-audit-progress-fill"
								style={ { width: progressPct + '%' } }
							/>
						</div>
						<p className="abds-seo-audit-progress-label">
							{ checked > 0
								? sprintf(
										/* translators: 1: pages checked so far, 2: total pages. */
										__(
											'%1$d of %2$d pages checked…',
											'abds-seo'
										),
										checked,
										total
								  )
								: __( 'Queued, starting…', 'abds-seo' ) }
						</p>
						{ stalled && (
							<Notice status="warning" isDismissible={ false }>
								{ __(
									"This hasn't moved in a while. On some hosting setups background tasks can be slow to start — if this doesn't progress for several minutes, check that WP-Cron / Action Scheduler is actually running on this site.",
									'abds-seo'
								) }
							</Notice>
						) }
					</div>
				) }
			</BentoCard>

			{ done && null === issues && (
				<div className="abds-seo-bento-card abds-seo-bento-card--full">
					<Spinner />
				</div>
			) }

			{ done && null !== issues && (
				<>
					<section className="abds-seo-bento-card abds-seo-bento-card--full">
						<h2 className="abds-seo-bento-card__title">
							{ __( 'Results', 'abds-seo' ) }
						</h2>
						<ScoreHeadline
							score={ status.avg_score || 0 }
							pages={ checked }
						/>
						<SeveritySummary
							issues={ issues }
							selected={ severityFilter }
							onSelect={ setSeverityFilter }
						/>
					</section>

					<section className="abds-seo-bento-card abds-seo-bento-card--full">
						<div className="abds-seo-issues-section-header">
							<h2 className="abds-seo-bento-card__title">
								{ 'issues' === viewMode
									? __( 'Issues found', 'abds-seo' )
									: __( 'Pages checked', 'abds-seo' ) }
							</h2>
							<ViewModeToggle
								mode={ viewMode }
								onChange={ setViewMode }
							/>
						</div>
						{ 'issues' === viewMode ? (
							<IssueAccordionList
								runId={ runId }
								issues={ filteredIssues }
								expandedKeys={ expandedIssueKeys }
								onToggle={ toggleIssue }
								hasFilter={ Boolean( severityFilter ) }
							/>
						) : (
							<PageAccordionList
								pages={ filteredPages }
								expandedIds={ expandedPageIds }
								onToggle={ togglePage }
								hasFilter={ Boolean( severityFilter ) }
							/>
						) }
					</section>
				</>
			) }
		</div>
	);
}

const root = document.getElementById( 'abds-seo-audit-root' );
if ( root ) {
	createRoot( root ).render( <AuditScreen /> );
}
