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
 * The 3-tile severity summary (D1).
 *
 * @param {Object} props        Props.
 * @param {Array}  props.issues Grouped issues from GET /audit/runs/{id}/issues.
 * @return {JSX.Element} The tiles.
 */
function SeveritySummary( { issues } ) {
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
		<div className="abds-seo-severity-summary">
			{ tiles.map( ( tile ) => (
				<div
					key={ tile.key }
					className={ `abds-seo-sev-tile abds-seo-sev-tile--${ tile.key }` }
				>
					<div className="abds-seo-sev-tile__n">
						{ counts[ tile.key ] }
					</div>
					<div className="abds-seo-sev-tile__lbl">{ tile.label }</div>
				</div>
			) ) }
		</div>
	);
}

/**
 * The grouped issue list (mockup Screen 3's issue-card pattern), one card
 * per distinct issue_key with a real severity badge (D1's addition) so the
 * 5-level detail survives even though the tiles above only show 3 groups.
 *
 * @param {Object} props        Props.
 * @param {Array}  props.issues Grouped issues from GET /audit/runs/{id}/issues.
 * @return {JSX.Element} The list.
 */
function IssueList( { issues } ) {
	if ( 0 === issues.length ) {
		return (
			<p className="abds-seo-bento-card__desc">
				{ __(
					'No issues found — every checked page passed.',
					'abds-seo'
				) }
			</p>
		);
	}

	return (
		<div className="abds-seo-issue-list">
			{ issues.map( ( issue ) => (
				<div
					key={ issue.issue_key }
					className={ `abds-seo-issue-card abds-seo-issue-card--${
						SEVERITY_TILE_GROUP[ issue.severity ] || 'info'
					}` }
				>
					<div
						className="abds-seo-issue-card__stripe"
						aria-hidden="true"
					/>
					<div className="abds-seo-issue-card__body">
						<span
							className={ `abds-seo-severity-badge abds-seo-severity-badge--${ issue.severity }` }
						>
							{ SEVERITY_BADGE_LABELS[ issue.severity ] ||
								issue.severity }
						</span>
						<h3>{ issue.message }</h3>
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
				</div>
			) ) }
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
				className="abds-seo-bento-card--form"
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

				{ done && (
					<p className="abds-seo-bento-card__desc">
						{ sprintf(
							/* translators: 1: pages checked, 2: average score. */
							__(
								'Checked %1$d pages — average score %2$d.',
								'abds-seo'
							),
							checked,
							Math.round( status.avg_score || 0 )
						) }
					</p>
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
						<SeveritySummary issues={ issues } />
					</section>

					<section className="abds-seo-bento-card abds-seo-bento-card--full">
						<h2 className="abds-seo-bento-card__title">
							{ __( 'Issues found', 'abds-seo' ) }
						</h2>
						<IssueList issues={ issues } />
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
